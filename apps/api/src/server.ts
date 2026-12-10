import { app } from "./app";
import { db } from "./db";
const server = app.listen(Number(process.env.PORT || 3001), "127.0.0.1", () =>
  console.log(
    "HTW API listening on http://127.0.0.1:" + (process.env.PORT || 3001),
  ),
);
process.on("SIGTERM", () =>
  server.close(() => {
    void db.$disconnect().then(() => process.exit(0));
  }),
);
