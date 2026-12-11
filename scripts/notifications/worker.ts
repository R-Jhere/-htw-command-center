import "dotenv/config";
import { validateRuntimeConfig } from "../../apps/api/src/config";
import { db } from "../../apps/api/src/db";
import { runNotificationWorkers } from "../../apps/api/src/notifications";

validateRuntimeConfig(process.env);

const eventId = process.env.NOTIFICATION_EVENT_ID?.trim() || undefined;

async function main() {
  const result = await runNotificationWorkers({ eventId });
  console.log(JSON.stringify({ ok: true, ...result }));
}

main()
  .catch((err) => {
    console.error("Notification worker failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
