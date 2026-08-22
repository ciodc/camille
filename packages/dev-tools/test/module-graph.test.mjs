import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const fixture = () => mkdtemp(path.join(os.tmpdir(), "camille-module-graph-"));

test("rejects module graph dependencies that cannot be shipped as immutable JavaScript", async () => {
  const { buildModuleIntegrityGraph } = await import("../dist/module-graph.js");
  const cases = [
    { source: 'import "react";', error: /unsupported import specifier/ },
    { source: 'import "../outside.js";', error: /escapes the build output/ },
    { source: 'import "./missing.js";', error: /Unable to read production module missing\.js/ },
    { source: 'import "./chunk.js?v=1";', error: /import query or fragment/ },
    { source: 'import "./theme.css";', error: /import is not JavaScript/ },
  ];

  for (const { source, error } of cases) {
    const root = await fixture();
    try {
      const dist = path.join(root, "dist");
      await mkdir(dist);
      await writeFile(path.join(dist, "entry.js"), source);
      await assert.rejects(buildModuleIntegrityGraph(dist, "entry.js"), error);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("rejects a module graph dependency whose symlink escapes the build output", async () => {
  const { buildModuleIntegrityGraph } = await import("../dist/module-graph.js");
  const root = await fixture();
  try {
    const dist = path.join(root, "dist");
    await mkdir(dist);
    await writeFile(path.join(dist, "entry.js"), 'import "./escaped.js";');
    await writeFile(path.join(root, "outside.js"), "export const secret = true;");
    await symlink(path.join(root, "outside.js"), path.join(dist, "escaped.js"));
    await assert.rejects(buildModuleIntegrityGraph(dist, "entry.js"), /symbolic link escapes the build output/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
