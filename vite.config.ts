import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  root: "apps/web",
  plugins: [react()],
  optimizeDeps: {
    include: ["react", "react-dom", "@tanstack/react-query", "lucide-react", "recharts"],
  },
  server: {
    port: Number(process.env.WEB_PORT || 5173),
    proxy: { "/api": process.env.API_TARGET || "http://127.0.0.1:3001" },
  },
  build: { outDir: "../../dist/web", emptyOutDir: true, sourcemap: false },
});
