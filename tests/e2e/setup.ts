import { db } from "../../apps/api/src/db";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { parseWorkbook } from "../../scripts/import/parse";
import { createSyntheticWorkbook } from "./synthetic-workbook";

export default async function setup() {
  if (!process.env.DATABASE_URL?.includes("/htw_test"))
    throw new Error("E2E requires isolated htw_test database");
  const password = randomUUID() + "!A";
  const email = randomUUID() + "@example.invalid";

  await mkdir(".data-test", { recursive: true });
  const syntheticSnapshot = createSyntheticWorkbook();
  const syntheticPath = ".data-test/synthetic-workbook.json";
  await writeFile(
    syntheticPath,
    JSON.stringify(syntheticSnapshot, null, 2),
    "utf8",
  );

  const parsed = parseWorkbook(syntheticSnapshot);
  if (parsed.errors.length) {
    throw new Error(
      "Synthetic E2E workbook failed validation: " + parsed.errors.join("; "),
    );
  }
  const event = await db.event.create({ data: parsed.event });
  const models: Record<string, string> = {
    departments: "department",
    tasks: "task",
    budget: "budgetCategory",
    inventory: "inventoryItem",
    prizes: "prizeAward",
    approvals: "approval",
    packages: "sponsorPackage",
  };
  for (const r of parsed.records) {
    await (db as any)[models[r.module]].create({
      data: { ...r.data, eventId: event.id },
    });
  }

  const importSandboxEvent = await db.event.create({
    data: {
      name: "E2E import sandbox",
      theme: "Sandbox",
      format: "Online",
      startDate: "2027-02-26",
      endDate: "2027-02-28",
    },
  });
  const user = await db.user.create({
    data: {
      name: "Test administrator",
      email,
      passwordHash: await bcrypt.hash(password, 4),
      memberships: {
        create: [
          {
            eventId: event.id,
            roles: ["Super Admin"],
            departmentIds: [],
          },
          {
            eventId: importSandboxEvent.id,
            roles: ["Super Admin"],
            departmentIds: [],
          },
        ],
      },
    },
  });
  await mkdir(".data-test", { recursive: true });
  await writeFile(
    ".data-test/e2e-auth.json",
    JSON.stringify({
      email,
      password,
      eventId: event.id,
      sandboxEventId: importSandboxEvent.id,
      userId: user.id,
    }),
    { mode: 0o600 },
  );
  await db.$disconnect();
}
