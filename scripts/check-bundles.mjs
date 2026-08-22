// Per-app gzip budgets. Both totals and the largest single chunk are checked: a total-only budget
// hides one oversized chunk behind good splitting, and a largest-only budget hides unbounded
// chunk count. Budgets sit just above current size so growth has to be deliberate.
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";

const gzipAsync = promisify(gzip);

const budgets = {
  master: { total: 850_000, largest: 640_000 },
  "react-demo": { total: 700_000, largest: 700_000 },
  "vue-demo": { total: 180_000, largest: 180_000 },
  "framework-demo": { total: 700_000, largest: 660_000 }
};

let failed = false;
for (const [app, budget] of Object.entries(budgets)) {
  const assets = resolve("apps", app, "dist", "assets");
  let names;
  try { names = await readdir(assets); } catch {
    console.error(`✗ ${app}: build assets missing at apps/${app}/dist/assets`);
    failed = true;
    continue;
  }
  const chunks = [];
  for (const name of names) {
    if (!name.endsWith(".js")) continue;
    chunks.push({ name, bytes: (await gzipAsync(await readFile(resolve(assets, name)))).byteLength });
  }
  if (chunks.length === 0) { console.error(`✗ ${app}: no JavaScript chunks emitted`); failed = true; continue; }
  chunks.sort((left, right) => right.bytes - left.bytes);
  const total = chunks.reduce((sum, chunk) => sum + chunk.bytes, 0);
  const largest = chunks[0];
  const overTotal = total > budget.total;
  const overLargest = largest.bytes > budget.largest;
  const mark = overTotal || overLargest ? "✗" : "✓";
  console.log(`${mark} ${app}: ${chunks.length} chunks, ${total} gzip bytes total (budget ${budget.total}); largest ${largest.name} ${largest.bytes} (budget ${budget.largest})`);
  if (overTotal) console.error(`  total exceeds budget by ${total - budget.total} bytes`);
  if (overLargest) console.error(`  largest chunk exceeds budget by ${largest.bytes - budget.largest} bytes`);
  if (overTotal || overLargest) failed = true;
}

if (failed) process.exitCode = 1;
