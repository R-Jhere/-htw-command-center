import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  globalSetup: "./tests/e2e/setup.ts",
  use: {
    baseURL: "http://localhost:5174",
    headless: true,
    launchOptions: {
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
      args: ["--no-sandbox"],
    },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npm run dev:api",
      url: "http://127.0.0.1:3002/api/v1/health",
      env: {
        PORT: "3002",
        APP_ORIGIN: "http://localhost:5174",
        MAIL_CAPTURE_PATH: ".data-test/mail-capture.jsonl",
      },
      reuseExistingServer: false,
    },
    {
      command: "npm run dev:web",
      url: "http://localhost:5174",
      env: { WEB_PORT: "5174", API_TARGET: "http://127.0.0.1:3002" },
      reuseExistingServer: false,
    },
  ],
  reporter: "list",
});
