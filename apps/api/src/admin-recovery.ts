import { readdir } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcryptjs";
import { z } from "zod";

const LOCAL_DB_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function assertLocalRecoveryEnvironment(
  env: Record<string, string | undefined> = process.env,
): { host: string; database: string } {
  if (env.NODE_ENV === "production") {
    throw new Error(
      "Super Admin CLI recovery is disabled when NODE_ENV=production",
    );
  }
  const rawUrl = env.DATABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error("DATABASE_URL is required");
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL");
  }
  if (!LOCAL_DB_HOSTS.has(parsed.hostname)) {
    throw new Error(
      `Local-only guard: refusing recovery against non-local database host "${parsed.hostname}"`,
    );
  }
  const database = parsed.pathname.replace(/^\/+/, "");
  if (!database) {
    throw new Error("DATABASE_URL must specify a database name");
  }
  return { host: parsed.hostname, database };
}

export async function checkSchemaCompatibility(
  dbClient: any,
  migrationsDir = path.resolve("prisma/migrations"),
): Promise<{
  applied: string[];
  pending: string[];
  compatible: boolean;
}> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const localMigrations = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  const rows: Array<{ migration_name: string; finished_at: Date | null }> =
    await dbClient.$queryRaw`
      SELECT migration_name, finished_at
      FROM "_prisma_migrations"
      ORDER BY started_at ASC
    `;
  const applied = rows
    .filter((r) => r.finished_at !== null)
    .map((r) => r.migration_name);
  const appliedSet = new Set(applied);
  const pending = localMigrations.filter((m) => !appliedSet.has(m));
  return { applied, pending, compatible: pending.length === 0 };
}

export async function inspectSuperAdminAccount(dbClient: any, rawEmail: string) {
  const email = z.string().email().max(254).parse(rawEmail.trim().toLowerCase());
  const user = await dbClient.user.findUnique({
    where: { email },
    select: {
      id: true,
      name: true,
      email: true,
      status: true,
      createdAt: true,
    },
  });
  if (!user) return null;
  const [memberships, activeSessions] = await Promise.all([
    dbClient.membership.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        eventId: true,
        roles: true,
        event: { select: { name: true } },
      },
    }),
    dbClient.session.count({
      where: { userId: user.id, expiresAt: { gt: new Date() } },
    }),
  ]);
  const isSuperAdmin = memberships.some((m: any) =>
    Array.isArray(m.roles) && m.roles.includes("Super Admin"),
  );
  return {
    ...user,
    isSuperAdmin,
    memberships,
    activeSessions,
  };
}

export async function recoverSuperAdminPassword(params: {
  dbClient: any;
  email: string;
  confirmPhrase: string;
  newPassword: string;
  env?: Record<string, string | undefined>;
}) {
  assertLocalRecoveryEnvironment(params.env ?? process.env);
  const email = z
    .string()
    .email()
    .max(254)
    .parse(params.email.trim().toLowerCase());
  const expectedPhrase = `RESET ${email}`;
  if (params.confirmPhrase.trim() !== expectedPhrase) {
    throw new Error(`Confirmation phrase must exactly match "${expectedPhrase}"`);
  }
  const password = z
    .string()
    .min(12, "Password must be at least 12 characters")
    .max(128, "Password must be at most 128 characters")
    .parse(params.newPassword);

  const account = await inspectSuperAdminAccount(params.dbClient, email);
  if (!account) {
    throw Object.assign(new Error(`No user account found for ${email}`), {
      status: 404,
    });
  }
  if (!account.isSuperAdmin) {
    throw Object.assign(
      new Error(`Account ${email} does not hold the Super Admin role`),
      { status: 403 },
    );
  }
  if (account.status !== "Active") {
    throw Object.assign(
      new Error(`Account ${email} is ${account.status}, not Active`),
      { status: 403 },
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const firstEventId = account.memberships[0]?.eventId ?? null;

  return params.dbClient.$transaction(async (tx: any) => {
    await tx.user.update({
      where: { id: account.id },
      data: { passwordHash },
      select: { id: true, email: true },
    });
    const revoked = await tx.session.deleteMany({
      where: { userId: account.id },
    });
    await tx.auditLog.create({
      data: {
        eventId: firstEventId,
        actorId: account.id,
        action: "super admin password recovered locally",
        module: "auth",
        recordId: account.id,
        after: {
          email: account.email,
          sessionsRevoked: revoked.count,
        },
      },
    });
    return {
      userId: account.id,
      email: account.email,
      sessionsRevoked: revoked.count,
    };
  });
}
