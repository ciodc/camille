import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";

const digest = (source: string) => createHash("sha384").update(source).digest("base64");

test("the default verified importer retries inside the shim under production CSP", async ({ page }) => {
  const entry = 'import { marker } from "./chunk.js"; export default { marker, mount() {}, unmount() {} };';
  const chunk = 'export const marker = "verified-browser-module";';
  let entryRequests = 0;
  let chunkRequests = 0;
  await page.route("**/remote/entry.js", async (route) => {
    entryRequests += 1;
    if (entryRequests === 2) await route.fulfill({ status: 503, contentType: "text/javascript", body: "temporary" });
    else await route.fulfill({ status: 200, contentType: "text/javascript", body: entry });
  });
  await page.route("**/remote/chunk.js", async (route) => {
    chunkRequests += 1;
    await route.fulfill({ status: 200, contentType: "text/javascript", body: chunk });
  });

  const response = await page.goto("/");
  expect(response?.headers()["content-security-policy"]).toContain("script-src 'self' blob:");
  const marker = await page.evaluate(async ({ entryDigest, chunkDigest }) => window.loadVerifiedModule({
    entry: `${location.origin}/remote/entry.js`,
    entryDigest,
    moduleIntegrity: { "./chunk.js": { algorithm: "sha384", digest: chunkDigest } },
    retries: 1
  }), { entryDigest: digest(entry), chunkDigest: digest(chunk) });

  expect(marker).toBe("verified-browser-module");
  expect(entryRequests).toBe(3);
  expect(chunkRequests).toBe(2);
});
