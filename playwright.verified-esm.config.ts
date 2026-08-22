import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: "verified-esm.spec.ts",
  timeout: 30_000,
  use: { baseURL: "http://127.0.0.1:4185", trace: "retain-on-failure" },
  webServer: {
    command: "pnpm --filter @camille/master exec vite --config ../../e2e/verified-esm.vite.config.ts",
    url: "http://127.0.0.1:4185",
    reuseExistingServer: false,
    timeout: 120_000
  },
  reporter: "list"
});
