import { defineConfig } from "@playwright/test";

// The static browser demo, served as files. Run `pnpm build:demo` first.
export default defineConfig({
  testDir: "e2e-demo",
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 90_000 }, // the first visit creates and fills the database
  reporter: "list",
  use: { baseURL: "http://localhost:3200", viewport: { width: 1280, height: 800 } },
  webServer: { command: "pnpm --filter web preview:demo", url: "http://localhost:3200", reuseExistingServer: false },
});
