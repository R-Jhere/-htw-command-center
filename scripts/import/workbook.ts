import { readFile } from "node:fs/promises";
import { db } from "../../apps/api/src/db";
import { previewImport, commitImport } from "../../apps/api/src/imports";
try {
  const snapshot = JSON.parse(
    await readFile(
      process.env.IMPORT_FILE || "docs/source-workbook.json",
      "utf8",
    ),
  );
  const report = await previewImport(snapshot);
  console.log(JSON.stringify(report, null, 2));
  if (report.errors.length)
    throw new Error("Import validation failed; nothing written");
  if (process.argv.includes("--confirm"))
    console.log(
      JSON.stringify(
        await commitImport(snapshot, { checksum: report.checksum }),
      ),
    );
} catch (e) {
  console.error(String(e));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
