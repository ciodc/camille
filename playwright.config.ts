import { defineConfig } from "@playwright/test";

// The preview build points identity at /session, which each spec fulfils. That keeps the shipped
// bundle fail-closed by default while letting the suite exercise both the authorized and the
// signed-out paths.
export default defineConfig({
  testDir: "./e2e",
  testIgnore: "verified-esm.spec.ts",
  timeout: 30_000,
  retries: process.env.CI ? 2 : 0,
  use: { baseURL: "http://127.0.0.1:4172", trace: "retain-on-failure" },
  webServer: {
    command: "VITE_IDENTITY_ENDPOINT=/session pnpm --filter @camille/master build && pnpm --filter @camille/master exec vite preview --host 127.0.0.1 --port 4172",
    url: "http://127.0.0.1:4172",
    reuseExistingServer: false,
    timeout: 120_000
  },
  reporter: "list"
});
