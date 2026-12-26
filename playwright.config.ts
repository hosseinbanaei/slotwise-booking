import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure", ...devices["Desktop Chrome"] },
  // Build both apps first (`pnpm build`). Ports 4000 and 3100 must be free.
  webServer: [
    { command: "node e2e/serve-api.mjs", url: "http://localhost:4000/api/health/ready", timeout: 120_000, reuseExistingServer: false },
    { command: "pnpm --filter web start", url: "http://localhost:3100", timeout: 120_000, reuseExistingServer: false },
  ],
});
