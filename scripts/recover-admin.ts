import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { db } from "../apps/api/src/db";
import {
  assertLocalRecoveryEnvironment,
  checkSchemaCompatibility,
  inspectSuperAdminAccount,
  recoverSuperAdminPassword,
} from "../apps/api/src/admin-recovery";

async function readHiddenLine(promptText: string): Promise<string> {
  if (!stdin.isTTY) {
    throw new Error("Use an interactive terminal for secure password entry");
  }
  stdout.write(promptText);
  stdin.setRawMode(true);
  stdin.resume();
  try {
    return await new Promise<string>((resolve, reject) => {
      let buffer = "";
      const onData = (chunk: Buffer) => {
        for (const char of chunk.toString()) {
          if (char === "\u0003") {
            stdin.off("data", onData);
            reject(new Error("Cancelled"));
            return;
          }
          if (char === "\r" || char === "\n") {
            stdin.off("data", onData);
            resolve(buffer);
            return;
          }
          if (char === "\u007f" || char === "\b") {
            buffer = buffer.slice(0, -1);
          } else {
            buffer += char;
          }
        }
      };
      stdin.on("data", onData);
    });
  } finally {
    stdin.setRawMode(false);
    stdin.pause();
    stdout.write("\n");
  }
}

async function main() {
  if (!stdin.isTTY) {
    throw new Error("Use an interactive terminal for secure Super Admin recovery");
  }
  const target = assertLocalRecoveryEnvironment(process.env);
  console.log(
    `Target local database: ${target.database} on ${target.host}`,
  );

  const schema = await checkSchemaCompatibility(db);
  if (!schema.compatible) {
    console.warn(
      `WARNING: Database "${target.database}" has ${schema.pending.length} pending Prisma migration(s): ${schema.pending.join(", ")}.`,
    );
    console.warn(
      "Password recovery can still update passwordHash safely, but API login against the current server requires applying pending migrations after taking a backup.",
    );
  }

  const rl = createInterface({ input: stdin, output: stdout });
  let email = "";
  let confirmPhrase = "";
  try {
    email = (await rl.question("Existing Super Admin email: "))
      .trim()
      .toLowerCase();
    const account = await inspectSuperAdminAccount(db, email);
    if (!account) {
      throw new Error(`No account found for ${email}`);
    }
    if (!account.isSuperAdmin) {
      throw new Error(`Account ${email} does not hold the Super Admin role`);
    }
    if (account.status !== "Active") {
      throw new Error(`Account ${email} is ${account.status} (expected Active)`);
    }

    console.log(
      `Found Super Admin: ${account.name} <${account.email}> (${account.status}, ${account.activeSessions} active session(s))`,
    );
    confirmPhrase = await rl.question(
      `Type "RESET ${account.email}" to confirm password reset: `,
    );
    if (confirmPhrase.trim() !== `RESET ${account.email}`) {
      throw new Error("Confirmation did not match; aborted without changes.");
    }
  } finally {
    rl.close();
  }

  const newPassword = await readHiddenLine(
    "New password (12-128 characters; input hidden): ",
  );
  const confirmPassword = await readHiddenLine(
    "Confirm new password (input hidden): ",
  );
  if (newPassword !== confirmPassword) {
    throw new Error("Passwords did not match; aborted without changes.");
  }

  const res = await recoverSuperAdminPassword({
    dbClient: db,
    email,
    confirmPhrase,
    newPassword,
  });

  console.log(
    `Password updated for ${res.email}. Revoked ${res.sessionsRevoked} session(s).`,
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    if (stdin.isTTY) stdin.setRawMode(false);
    await db.$disconnect();
  });
