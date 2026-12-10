import { db } from "../../apps/api/src/db";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { parseWorkbook } from "../../scripts/import/parse";
export default async function setup() {
  if (!process.env.DATABASE_URL?.includes("/htw_test"))
    throw new Error("E2E requires isolated htw_test database");
  const password = randomUUID() + "!A";
  const email = randomUUID() + "@example.invalid";
  let event;
  if (existsSync("docs/source-workbook.json")) {
    const parsed = parseWorkbook(
      JSON.parse(await readFile("docs/source-workbook.json", "utf8")),
    );
    event = await db.event.create({ data: parsed.event });
    const models: Record<string, string> = {
      departments: "department",
      tasks: "task",
      budget: "budgetCategory",
      inventory: "inventoryItem",
      prizes: "prizeAward",
      approvals: "approval",
      packages: "sponsorPackage",
    };
    for (const r of parsed.records)
      await (db as any)[models[r.module]].create({
        data: { ...r.data, eventId: event.id },
      });
  } else {
    event = await db.event.create({
      data: {
        name: "E2E test event",
        theme: "Test theme",
        format: "Offline",
        startDate: "2027-02-26",
        endDate: "2027-02-28",
      },
    });
    await db.department.create({
      data: { eventId: event.id, name: "Technical", plannedSlots: 5 },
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
