import { db } from "../apps/api/src/db";
import { token, hash } from "../apps/api/src/auth";
import { z } from "zod";
import { mkdir, writeFile } from "node:fs/promises";
const [name, emailInput] = process.argv.slice(2);
try {
  const email = z.string().email().parse(emailInput).toLowerCase();
  z.string().min(1).parse(name);
  if (
    (await db.user.count()) ||
    (await db.invitation.count({
      where: {
        kind: "invite",
        acceptedAt: null,
        expiresAt: { gt: new Date() },
      },
    }))
  )
    throw new Error(
      "Bootstrap is disabled while users or live invitations exist.",
    );
  const event = await db.event.findFirstOrThrow();
  const raw = token();
  await db.$transaction(async (tx) => {
    await tx.invitation.create({
      data: {
        name,
        email,
        eventId: event.id,
        roles: ["Super Admin"],
        departmentIds: [],
        tokenHash: hash(raw),
        expiresAt: new Date(Date.now() + 48 * 3600000),
        invitedBy: "local-bootstrap",
      },
    });
    await tx.auditLog.create({
      data: {
        eventId: event.id,
        action: "initial administrator invitation created",
        module: "auth",
        after: { name, email },
      },
    });
  });
  await mkdir(".data", { recursive: true, mode: 0o700 });
  await writeFile(
    ".data/admin-activation.txt",
    `${process.env.APP_ORIGIN}/?invite=${raw}\n`,
    { mode: 0o600 },
  );
  console.log(
    "One-time activation link saved privately to .data/admin-activation.txt; expires in 48 hours.",
  );
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
