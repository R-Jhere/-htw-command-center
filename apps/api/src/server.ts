import "dotenv/config";
import { validateRuntimeConfig } from "./config";
import { app } from "./app";
import { db } from "./db";
import { processNotificationOutbox } from "./notifications";
validateRuntimeConfig(process.env);
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 3001);
const server = app.listen(port, host, () => {
  console.log(`HTW API listening on http://${host}:${port}`);
  // Resume any pending outbox deliveries that remained before a restart.
  void processNotificationOutbox().catch((err) => {
    console.error(
      "Outbox startup resume failed:",
      err instanceof Error ? err.message : err,
    );
  });
});
process.on("SIGTERM", () =>
  server.close(() => {
    void db.$disconnect().then(() => process.exit(0));
  }),
);
