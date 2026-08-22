// Integrated modules must reach the platform through host capabilities, never through browser
// globals. The previous version inspected four hardcoded filenames, so renaming a file bypassed
// it entirely; this walks every source file in apps/ and packages/.
import { readFile, readdir } from "node:fs/promises";
import { resolve, relative } from "node:path";

const prohibited = [
  { pattern: /\bwindow\.fetch\b/, use: "the http capability" },
  { pattern: /\blocalStorage\b/, use: "the storage capability" },
  { pattern: /\bsessionStorage\b/, use: "the storage capability" },
  { pattern: /\bwindow\.history\b/, use: "the navigation or route capability" },
  { pattern: /\bwindow\.dispatchEvent\b/, use: "the events capability" },
  { pattern: /\bdocument\.cookie\b/, use: "the storage capability" }
];

// Directories that legitimately own platform globals: the host kernel, adapters that implement the
// capabilities, and development tooling that runs outside the sandbox.
const exempt = [
  "packages/shadow-host", "packages/sandbox-runtime", "packages/platform-services",
  "packages/module-loader", "packages/dev-tools", "packages/host-config",
  "packages/microapp-router", "packages/runtime", "apps/master"
];

const roots = ["apps", "packages"];
const skipDirs = new Set(["node_modules", "dist", ".turbo", "coverage"]);
const sourceFile = /\.(ts|tsx|mts|cts|js|jsx|mjs)$/;

async function* walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) { if (!skipDirs.has(entry.name)) yield* walk(full); }
    else if (sourceFile.test(entry.name) && !entry.name.includes(".test.")) yield full;
  }
}

const issues = [];
for (const root of roots) {
  for await (const file of walk(resolve(root))) {
    const rel = relative(process.cwd(), file).replaceAll("\\", "/");
    if (exempt.some((prefix) => rel.startsWith(prefix))) continue;
    const source = await readFile(file, "utf8");
    source.split("\n").forEach((line, index) => {
      if (line.trimStart().startsWith("//") || line.trimStart().startsWith("*")) return;
      for (const { pattern, use } of prohibited) {
        if (pattern.test(line)) issues.push(`${rel}:${index + 1} uses ${pattern.source} — use ${use}`);
      }
    });
  }
}

if (issues.length) {
  issues.forEach((issue) => console.error(`✗ ${issue}`));
  console.error(`\n${issues.length} platform-global boundary violation(s)`);
  process.exitCode = 1;
} else {
  console.log("✓ integrated modules use host capabilities instead of platform globals");
}
