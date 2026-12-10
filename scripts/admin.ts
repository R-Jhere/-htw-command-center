import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "../apps/api/src/db";
const rl = createInterface({ input: stdin, output: stdout });
try {
  const email = z
    .string()
    .email()
    .parse((await rl.question("Super Admin email: ")).trim().toLowerCase());
  const name = z
    .string()
    .min(1)
    .parse((await rl.question("Display name: ")).trim());
  stdout.write("Password (12+ characters; input hidden): ");
  rl.close();
  if (!stdin.isTTY)
    throw new Error("Use an interactive terminal for secure password entry");
  stdin.setRawMode(true);
  stdin.resume();
  const password = await new Promise<string>((resolve, reject) => {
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
        if (char === "\u007f") buffer = buffer.slice(0, -1);
        else buffer += char;
      }
    };
    stdin.on("data", onData);
  });
  stdin.setRawMode(false);
  stdin.pause();
  stdout.write("\n");
  z.string().min(12).max(128).parse(password);
  const event = await db.event.findFirstOrThrow();
  await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { name, email, passwordHash: await bcrypt.hash(password, 12) },
    });
    await tx.membership.create({
      data: {
        eventId: event.id,
        userId: user.id,
        roles: ["Super Admin"],
        departmentIds: [],
      },
    });
    await tx.auditLog.create({
      data: {
        eventId: event.id,
        actorId: user.id,
        action: "administrator provisioned locally",
        module: "users",
        recordId: user.id,
      },
    });
  });
  console.log("Administrator created. Sign in with your email and password.");
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  if (stdin.isTTY) stdin.setRawMode(false);
  rl.close();
  await db.$disconnect();
}
