// Test files must name the source they cover.
//
// Without a convention the layout drifts to a mix of index.test.ts, registry.test.ts and
// renderer.test.ts, and appending to the wrong file — or creating a stray one that no source
// imports — becomes easy and silent.
//
// Convention: `<stem>.test.ts` covers `<stem>.ts` in the same directory. A second suite for the
// same source uses `<stem>.<aspect>.test.ts`.
import { readdir } from "node:fs/promises";
import { resolve, relative } from "node:path";

const skipDirs = new Set(["node_modules", "dist", "coverage", ".turbo"]);
const testFile = /\.test\.(ts|tsx)$/;

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) yield* walk(full); }
    else yield full;
  }
}

const issues = [];
for (const root of ["packages", "apps"]) {
  const files = [];
  for await (const file of walk(resolve(root))) files.push(file);
  const present = new Set(files.map((file) => relative(process.cwd(), file).replaceAll("\\", "/")));

  for (const file of files) {
    const rel = relative(process.cwd(), file).replaceAll("\\", "/");
    if (!testFile.test(rel)) continue;
    const directory = rel.slice(0, rel.lastIndexOf("/"));
    const base = rel.slice(directory.length + 1);
    const stem = base.replace(/\.test\.(ts|tsx)$/, "").split(".")[0];
    const covered = [`${directory}/${stem}.ts`, `${directory}/${stem}.tsx`].some((candidate) => present.has(candidate));
    if (!covered) {
      issues.push(`${rel} does not name a source file. Expected a sibling ${stem}.ts or ${stem}.tsx — rename to <source>.test.ts, or <source>.<aspect>.test.ts for an extra suite.`);
    }
  }
}

if (issues.length) {
  issues.forEach((issue) => console.error(`✗ ${issue}`));
  process.exitCode = 1;
} else {
  console.log("✓ test files name the sources they cover");
}
