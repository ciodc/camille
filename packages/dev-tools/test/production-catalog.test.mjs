import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const fixtureRoot = () => mkdtemp(path.join(os.tmpdir(), "camille-production-catalog-"));
const sha384 = (value) => createHash("sha384").update(value).digest("base64");

test("production catalog generation writes page configuration without copying remote assets", async () => {
  const root = await fixtureRoot();
  const outputDirectory = path.join(root, "page-config");
  const hostPublicDirectory = path.join(root, "apps", "host", "public");
  const remoteEntry = 'export { value } from "./container-chunk.js";';
  const containerChunk = "export const value = 1;";
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist"), { recursive: true }),
      mkdir(hostPublicDirectory, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({
        catalogVersion: "1",
        applications: [{ id: "users", source: "apps/users", enabled: true, routePrefix: "/users", remoteName: "users", artifactName: "camille-user" }],
      })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({
        assetOrigin: "https://assets.example.test/camille",
        catalogOutputDirectory: "dist/camille-page-config",
        host: { id: "host", buildScript: "build" },
      })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({
        manifestVersion: "1.0.0",
        version: "1.0.0",
        runtimeRange: ">=1.0.0 <2.0.0",
        framework: "react",
        entryType: "html",
        federation: { remoteEntry: "remoteEntry.js", exposedModule: "./App", remoteType: "module" },
        routes: [{ path: "/users", title: "Users", permission: "users:view" }],
        capabilities: [],
        routing: { mode: "host" },
      })),
      writeFile(path.join(root, "apps", "users", "dist", "index.html"), "<main>users</main>"),
      writeFile(path.join(root, "apps", "users", "dist", "remoteEntry.js"), remoteEntry),
      writeFile(path.join(root, "apps", "users", "dist", "container-chunk.js"), containerChunk),
    ]);

    const { generateProductionCatalog } = await import("../dist/production.js");
    assert.equal(await generateProductionCatalog(root, outputDirectory), 1);
    const catalog = JSON.parse(await readFile(path.join(outputDirectory, "catalog.json"), "utf8"));
    const manifest = JSON.parse(await readFile(path.join(outputDirectory, "manifests", "users.json"), "utf8"));
    assert.equal(catalog.applications[0].manifest, "/manifests/users.json");
    assert.equal(manifest.entry, "https://assets.example.test/camille/camille-user/index.html");
    assert.equal(manifest.federation.remoteEntry, "https://assets.example.test/camille/camille-user/remoteEntry.js");
    assert.deepEqual(manifest.federation.moduleIntegrity, {
      "./container-chunk.js": { algorithm: "sha384", digest: sha384(containerChunk) },
    });
    assert.deepEqual(manifest.allowedOrigins, ["https://assets.example.test"]);
    assert.equal(await stat(path.join(hostPublicDirectory, "camille-user")).catch(() => null), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("production catalog rejects application IDs that could escape manifest output", async () => {
  const root = await fixtureRoot();
  const outputDirectory = path.join(root, "page-config");
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({
        catalogVersion: "1",
        applications: [{ id: "../../escaped", source: "apps/users", enabled: true, routePrefix: "/users", remoteName: "users", artifactName: "camille-user" }],
      })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({
        assetOrigin: "https://assets.example.test/camille",
        host: { id: "host", buildScript: "build" },
      })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({ federation: { remoteEntry: "remoteEntry.js" } })),
      writeFile(path.join(root, "apps", "users", "dist", "index.html"), "<main>users</main>"),
      writeFile(path.join(root, "apps", "users", "dist", "remoteEntry.js"), "window.users = {};"),
    ]);

    const { generateProductionCatalog } = await import("../dist/production.js");
    await assert.rejects(generateProductionCatalog(root, outputDirectory), /invalid application id/i);
    assert.equal(await stat(outputDirectory).catch(() => null), null);
    assert.equal(await stat(path.join(root, "escaped.json")).catch(() => null), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("production catalog generates integrity for a complete code-split ESM graph", async () => {
  const root = await fixtureRoot();
  const outputDirectory = path.join(root, "page-config");
  const entry = 'import { rows } from "./chunks/rows.js"; export async function lazy(){ return import("./chunks/lazy.js"); } export default rows;';
  const rows = 'export { format } from "./format.js"; export const rows = [];';
  const format = 'export const format = (value) => String(value);';
  const lazy = 'export const value = "lazy";';
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist", "chunks"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({
        catalogVersion: "1",
        applications: [{ id: "users", source: "apps/users", enabled: true, routePrefix: "/users", artifactName: "camille-user" }],
      })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({
        assetOrigin: "https://assets.example.test/camille",
        host: { id: "host", buildScript: "build" },
      })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({
        manifestVersion: "1.0.0",
        version: "1.0.0",
        runtimeRange: ">=1.0.0 <2.0.0",
        framework: "react",
        entry: "entry.js",
        entryType: "module",
        routes: [{ path: "/users", title: "Users" }],
        capabilities: [],
        routing: { mode: "host" },
      })),
      writeFile(path.join(root, "apps", "users", "dist", "entry.js"), entry),
      writeFile(path.join(root, "apps", "users", "dist", "chunks", "rows.js"), rows),
      writeFile(path.join(root, "apps", "users", "dist", "chunks", "format.js"), format),
      writeFile(path.join(root, "apps", "users", "dist", "chunks", "lazy.js"), lazy),
    ]);

    const { generateProductionCatalog } = await import("../dist/production.js");
    assert.equal(await generateProductionCatalog(root, outputDirectory), 1);
    const manifest = JSON.parse(await readFile(path.join(outputDirectory, "manifests", "users.json"), "utf8"));
    assert.equal(manifest.entry, "https://assets.example.test/camille/camille-user/entry.js");
    assert.deepEqual(manifest.integrity, { algorithm: "sha384", digest: sha384(entry) });
    assert.deepEqual(manifest.moduleIntegrity, {
      "./chunks/rows.js": { algorithm: "sha384", digest: sha384(rows) },
      "./chunks/lazy.js": { algorithm: "sha384", digest: sha384(lazy) },
      "./chunks/format.js": { algorithm: "sha384", digest: sha384(format) },
    });
    assert.equal(manifest.federation, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("production module graph rejects dependencies that cannot be enumerated", async () => {
  const root = await fixtureRoot();
  const outputDirectory = path.join(root, "page-config");
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({ catalogVersion: "1", applications: [{ id: "users", source: "apps/users", enabled: true, routePrefix: "/users", artifactName: "camille-user" }] })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({ assetOrigin: "https://assets.example.test/camille", host: { id: "host", buildScript: "build" } })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({ manifestVersion: "1.0.0", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entry: "entry.js", entryType: "module", integrity: { algorithm: "sha384", digest: "stale" }, moduleIntegrity: { "./stale.js": { algorithm: "sha384", digest: "stale" } }, routes: [{ path: "/users", title: "Users" }], capabilities: [], routing: { mode: "host" } })),
      writeFile(path.join(root, "apps", "users", "dist", "entry.js"), 'const chunk = "lazy.js"; export default import(`./${chunk}`);'),
    ]);

    const { generateProductionCatalog } = await import("../dist/production.js");
    await assert.rejects(generateProductionCatalog(root, outputDirectory), /computed dynamic import/);
    assert.equal(await stat(outputDirectory).catch(() => null), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("production catalog omits an empty integrity graph for a self-contained module", async () => {
  const root = await fixtureRoot();
  const outputDirectory = path.join(root, "page-config");
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({ catalogVersion: "1", applications: [{ id: "users", source: "apps/users", enabled: true, routePrefix: "/users", artifactName: "camille-user" }] })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({ assetOrigin: "https://assets.example.test/camille", host: { id: "host", buildScript: "build" } })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({ manifestVersion: "1.0.0", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entry: "entry.js", entryType: "module", integrity: { algorithm: "sha384", digest: "stale" }, moduleIntegrity: { "./stale.js": { algorithm: "sha384", digest: "stale" } }, routes: [{ path: "/users", title: "Users" }], capabilities: [], routing: { mode: "host" } })),
      writeFile(path.join(root, "apps", "users", "dist", "entry.js"), "export default { mount(){}, unmount(){} };"),
    ]);

    const { generateProductionCatalog } = await import("../dist/production.js");
    assert.equal(await generateProductionCatalog(root, outputDirectory), 1);
    const manifest = JSON.parse(await readFile(path.join(outputDirectory, "manifests", "users.json"), "utf8"));
    assert.equal("moduleIntegrity" in manifest, false);
    assert.deepEqual(manifest.integrity, { algorithm: "sha384", digest: sha384("export default { mount(){}, unmount(){} };") });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
