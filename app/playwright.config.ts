import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 360_000,
  expect: { timeout: 30_000 },
  use: {
    baseURL: "http://localhost:3299",
  },
  webServer: {
    command: "rm -f data/e2e.db data/e2e.db-wal data/e2e.db-shm && npx next dev --port 3299",
    url: "http://localhost:3299",
    reuseExistingServer: false,
    timeout: 120_000,
    env: { DB_PATH: "data/e2e.db", ADMIN_KEY: "e2e-admin-key" },
  },
});
