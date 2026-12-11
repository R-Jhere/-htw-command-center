import "dotenv/config";
import { existsSync } from "node:fs";
import path from "node:path";
import { validateRuntimeConfig } from "./config";
import { app, markServerShuttingDown } from "./app";
import { db } from "./db";
import {
  processNotificationOutbox,
  waitForOutboxKicks,
} from "./notifications";

validateRuntimeConfig(process.env);
if (
  process.env.NODE_ENV === "production" &&
  !existsSync(path.resolve("dist/web/index.html"))
) {
  throw new Error(
    "Compiled frontend assets missing at dist/web/index.html. Run npm run build before starting in production.",
  );
}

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

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  markServerShuttingDown();
  const forceTimer = setTimeout(() => {
    console.error(`Forced exit after 10s drain timeout (${signal})`);
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    await waitForOutboxKicks();
    await db.$disconnect();
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (err) {
    console.error(
      "Error during graceful shutdown:",
      err instanceof Error ? err.message : err,
    );
    clearTimeout(forceTimer);
    process.exit(1);
  }
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
