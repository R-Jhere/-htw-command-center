import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync("./package.json", "utf8")) as {
  dependencies?: Record<string, string>;
};
const runtimeDeps = Object.keys(pkg.dependencies || {});
const nodeBuiltins = new Set(
  builtinModules.flatMap((m) => [m, `node:${m}`]),
);

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/server",
    emptyOutDir: true,
    sourcemap: false,
    ssr: true,
    target: "node20",
    rollupOptions: {
      input: {
        server: "apps/api/src/server.ts",
        worker: "scripts/notifications/worker.ts",
        "recover-admin": "scripts/recover-admin.ts",
        admin: "scripts/admin.ts",
        workbook: "scripts/import/workbook.ts",
      },
      external: (id) =>
        nodeBuiltins.has(id) ||
        runtimeDeps.some((dep) => id === dep || id.startsWith(`${dep}/`)),
      output: {
        format: "es",
        entryFileNames: "[name].mjs",
        chunkFileNames: "chunks/[name]-[hash].mjs",
      },
    },
  },
});
