// Fails when the committed standalone validators no longer match the schema source.
//
// The validators are generated from microapp-schema.ts and committed so the browser gets strict
// Ajv validation without runtime code evaluation. That means the schema and its compiled form can
// drift, and a stale validator silently enforces yesterday's rules.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const generated = resolve("packages/schema-core/src/generated/validators.js");
const before = await readFile(generated, "utf8");

try {
  execFileSync("node", ["scripts/generate-validators.mjs"], { cwd: resolve("packages/schema-core"), stdio: "pipe" });
} catch (error) {
  console.error("✗ could not regenerate validators:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
  process.exit();
}

const after = await readFile(generated, "utf8");
if (before === after) {
  console.log("✓ generated validators match the schema source");
} else {
  // Leave the regenerated file in place: it is what should be committed.
  await writeFile(generated, after);
  console.error("✗ generated validators are stale. Commit the regenerated file:");
  console.error("    pnpm --filter @camille/schema-core generate:validators");
  process.exitCode = 1;
}
