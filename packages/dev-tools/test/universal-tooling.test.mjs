import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const fixtureRoot = () => mkdtemp(path.join(os.tmpdir(), "camille-dev-universal-"));

async function writeProject(root, applicationId = "users") {
  await Promise.all([
    mkdir(path.join(root, "config"), { recursive: true }),
    mkdir(path.join(root, "apps", "users"), { recursive: true }),
    mkdir(path.join(root, "hosts", "portal"), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({ integrity: { algorithm: "sha384", digest: "entry" }, moduleIntegrity: { "./chunk.js": { algorithm: "sha384", digest: "chunk" } }, federation: { remoteEntry: "assets/users-entry.js", integrity: { algorithm: "sha384", digest: "remote" }, moduleIntegrity: { "./container.js": { algorithm: "sha384", digest: "container" } } } })),
    writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({
      applications: [{ id: applicationId, source: "apps/users", enabled: true, routePrefix: "/users", remoteName: "users" }],
    })),
    writeFile(path.join(root, "config", "camille-dev-apps.json"), JSON.stringify({
      host: {
        id: "portal",
        port: 8092,
        source: "hosts/portal",
        publicDirectory: "static",
        environment: { VITE_CAMILLE_CATALOG_URL: "${CAMILLE_CATALOG_URL}" },
      },
      catalogPath: "/camille-dev-catalog.json",
      applications: [{
        id: applicationId,
        source: "apps/users",
        buildScript: "build:camille",
        serveScript: "serve:camille",
        environment: { VITE_CAMILLE_PORT: "${CAMILLE_DEV_PORT}" },
        checkScript: "check:camille",
        fingerprintFiles: ["tooling/build.config.mjs"],
        fingerprintEnvironment: ["CAMILLE_THEME"],
      }],
    })),
  ]);
}

test("loads portable host and application configuration", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    const { loadCamilleDevProject } = await import("../dist/project.js");
    const project = await loadCamilleDevProject(root);
    assert.equal(project.host.source, "hosts/portal");
    assert.equal(project.host.publicDirectory, "static");
    assert.equal(project.host.environment.VITE_CAMILLE_CATALOG_URL, "${CAMILLE_CATALOG_URL}");
    assert.equal(project.applications[0].checkScript, "check:camille");
    assert.deepEqual(project.applications[0].fingerprintFiles, ["tooling/build.config.mjs"]);
    assert.deepEqual(project.applications[0].fingerprintEnvironment, ["CAMILLE_THEME"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects an enabled production application missing development configuration", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    const productionPath = path.join(root, "config", "camille-apps.json");
    const production = JSON.parse(await readFile(productionPath, "utf8"));
    production.applications.push({ id: "inventory", source: "apps/users", enabled: true, routePrefix: "/inventory", remoteName: "inventory" });
    await writeFile(productionPath, JSON.stringify(production));
    const { loadCamilleDevProject } = await import("../dist/project.js");
    await assert.rejects(loadCamilleDevProject(root), /Enabled production application is missing development configuration: inventory/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects duplicate enabled production application ids", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    const productionPath = path.join(root, "config", "camille-apps.json");
    const production = JSON.parse(await readFile(productionPath, "utf8"));
    production.applications.push({ ...production.applications[0] });
    await writeFile(productionPath, JSON.stringify(production));
    const { loadCamilleDevProject } = await import("../dist/project.js");
    await assert.rejects(loadCamilleDevProject(root), /Duplicate enabled production application id: users/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("writes catalogs to the configured host location and preserves the remote entry filename", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    const [{ loadCamilleDevProject }, { createDevelopmentManifest, writeHostCatalog }] = await Promise.all([
      import("../dist/project.js"),
      import("../dist/catalog.js"),
    ]);
    const project = await loadCamilleDevProject(root);
    const app = project.applications[0];
    const manifest = await createDevelopmentManifest(project, app, "http://127.0.0.1:4400");
    assert.equal(manifest.federation.remoteEntry, "http://127.0.0.1:4400/assets/users-entry.js");
    assert.equal(manifest.integrity, undefined);
    assert.equal(manifest.moduleIntegrity, undefined);
    assert.equal(manifest.federation.integrity, undefined);
    assert.equal(manifest.federation.moduleIntegrity, undefined);
    assert.match(await writeHostCatalog(project, [{ id: app.id, manifest: "http://127.0.0.1:4400/camille.manifest.json" }]), /hosts\/portal\/static/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("generates a development manifest for a direct ESM entry without adding federation", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    await writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({
      manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react",
      entry: "entry.js", entryType: "module", integrity: { algorithm: "sha384", digest: "entry" },
      moduleIntegrity: { "./chunk.js": { algorithm: "sha384", digest: "chunk" } }, routes: [{ path: "/users", title: "Users" }], capabilities: []
    }));
    const [{ loadCamilleDevProject }, { createDevelopmentManifest }] = await Promise.all([import("../dist/project.js"), import("../dist/catalog.js")]);
    const project = await loadCamilleDevProject(root);
    const manifest = await createDevelopmentManifest(project, project.applications[0], "http://127.0.0.1:4400");
    assert.equal(manifest.entry, "http://127.0.0.1:4400/entry.js");
    assert.equal(manifest.federation, undefined);
    assert.equal(manifest.integrity, undefined);
    assert.equal(manifest.moduleIntegrity, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("resolves portable environment aliases from the generic contract", async () => {
  const { resolveDevelopmentEnvironment } = await import("../dist/environment.js");
  const environment = resolveDevelopmentEnvironment(
    { VITE_CAMILLE_CATALOG_URL: "${CAMILLE_CATALOG_URL}" },
    { CAMILLE_DEVELOPMENT: "true", CAMILLE_CATALOG_URL: "/catalog.json" },
  );
  assert.equal(environment.CAMILLE_DEVELOPMENT, "true");
  assert.equal(environment.CAMILLE_CATALOG_URL, "/catalog.json");
  assert.equal(environment.VITE_CAMILLE_CATALOG_URL, "/catalog.json");
});

test("supplies the host with the exact generated manifest origins", async () => {
  const { createHostGenericEnvironment } = await import("../dist/orchestrator.js");
  const environment = createHostGenericEnvironment(
    { host: { origin: "http://localhost:4175" }, catalogPath: "/camille-dev-catalog.json" },
    [
      { manifest: "http://127.0.0.1:49152/camille.manifest.json" },
      { manifest: "http://127.0.0.1:49153/manifests/operations.json" },
      { manifest: "http://127.0.0.1:49152/duplicate.json" },
    ],
  );
  assert.equal(environment.CAMILLE_REMOTE_ORIGINS, '["http://127.0.0.1:49152","http://127.0.0.1:49153"]');
});

test("checks a framework-neutral project without loading a Vue config", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root);
    const configPath = path.join(root, "config", "camille-dev-apps.json");
    const config = JSON.parse(await readFile(configPath, "utf8"));
    delete config.applications[0].checkScript;
    await writeFile(configPath, JSON.stringify(config));
    const cli = new URL("../bin/camille-dev.mjs", import.meta.url).pathname;
    const result = spawnSync(process.execPath, [cli, "check-configs", "--project-root", root], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("bounds a hanging readiness request by its deadline", async () => {
  const server = createServer((_request, _response) => {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const { waitForHttp } = await import("../dist/ports.js");
  try {
    const outcome = await Promise.race([
      waitForHttp(`http://127.0.0.1:${address.port}`, undefined, 100).then(() => "resolved", () => "rejected"),
      new Promise((resolve) => setTimeout(() => resolve("pending"), 500)),
    ]);
    assert.equal(outcome, "rejected");
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("promotes queued warmup work when the same app is requested interactively", async () => {
  const { DevelopmentBuildQueue } = await import("../dist/cache/builder.js");
  const app = (id) => ({ id, source: `apps/${id}`, manifestPath: "/camille.manifest.json", buildScript: "build", serveScript: "serve", routePrefix: `/${id}`, remoteName: id, isolation: "light-dom", cachePolicy: "unmount", environment: {}, fingerprintFiles: [], fingerprintEnvironment: [] });
  const queue = new DevelopmentBuildQueue(
    { root: ".", cache: { buildConcurrency: 0, backgroundConcurrency: 0 } },
    { lookup: () => undefined },
    () => "http://127.0.0.1:4400",
  );
  const warmup = queue.request(app("warmup"), "a", "background");
  const pending = queue.request(app("interactive"), "b", "background");
  const interactive = queue.request(app("interactive"), "b", "foreground");
  assert.equal(queue.foreground[0]?.app.id, "interactive");
  queue.cancel();
  await Promise.all([warmup, pending, interactive].map((promise) => promise.catch(() => undefined)));
});

test("fingerprints the declared build recipe, files, and environment", async () => {
  const root = await fixtureRoot();
  const previousTheme = process.env.CAMILLE_THEME;
  try {
    await writeProject(root);
    await mkdir(path.join(root, "tooling"), { recursive: true });
    await Promise.all([
      writeFile(path.join(root, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n"),
      writeFile(path.join(root, "tooling", "build.config.mjs"), "export default 'first';\n"),
    ]);
    const [{ loadCamilleDevProject }, { fingerprintApplication }] = await Promise.all([
      import("../dist/project.js"),
      import("../dist/cache/fingerprint.js"),
    ]);
    const app = (await loadCamilleDevProject(root)).applications[0];
    process.env.CAMILLE_THEME = "light";
    const initial = (await fingerprintApplication(root, app)).digest;
    const changedScript = (await fingerprintApplication(root, { ...app, buildScript: "build:alternate" })).digest;
    await writeFile(path.join(root, "tooling", "build.config.mjs"), "export default 'second';\n");
    const changedFile = (await fingerprintApplication(root, app)).digest;
    process.env.CAMILLE_THEME = "dark";
    const changedEnvironment = (await fingerprintApplication(root, app)).digest;
    assert.notEqual(initial, changedScript);
    assert.notEqual(initial, changedFile);
    assert.notEqual(changedFile, changedEnvironment);
  } finally {
    if (previousTheme === undefined) delete process.env.CAMILLE_THEME;
    else process.env.CAMILLE_THEME = previousTheme;
    await rm(root, { recursive: true, force: true });
  }
});

test("retains cached artifacts with a declared non-default remote entry", async () => {
  const root = await fixtureRoot();
  try {
    const { DevelopmentCacheStore } = await import("../dist/cache/store.js");
    const store = await DevelopmentCacheStore.open(root, 1024 * 1024);
    const staging = await store.createStaging("users");
    const artifact = path.join(staging, "artifact");
    await mkdir(path.join(artifact, "assets"), { recursive: true });
    await Promise.all([
      writeFile(path.join(artifact, "index.html"), "index"),
      writeFile(path.join(artifact, "assets", "users-entry.js"), "remote"),
      writeFile(path.join(artifact, "camille.manifest.json"), "{}"),
    ]);
    await store.promote("users", "fingerprint", staging, "assets/users-entry.js");
    const reopened = await DevelopmentCacheStore.open(root, 1024 * 1024);
    assert.ok(reopened.lookup("users", "fingerprint"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("retains a cached direct ESM artifact without requiring an HTML document", async () => {
  const root = await fixtureRoot();
  try {
    const { DevelopmentCacheStore } = await import("../dist/cache/store.js");
    const store = await DevelopmentCacheStore.open(root, 1024 * 1024);
    const staging = await store.createStaging("users");
    const artifact = path.join(staging, "artifact");
    await mkdir(artifact, { recursive: true });
    await Promise.all([
      writeFile(path.join(artifact, "entry.js"), "export default {};"),
      writeFile(path.join(artifact, "camille.manifest.json"), "{}"),
    ]);
    await store.promote("users", "direct-esm", staging, "entry.js", "module");
    const reopened = await DevelopmentCacheStore.open(root, 1024 * 1024);
    assert.equal(reopened.lookup("users", "direct-esm")?.entryType, "module");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects an invalid normalized production manifest before emitting artifacts", async () => {
  const root = await fixtureRoot();
  try {
    await Promise.all([
      mkdir(path.join(root, "config"), { recursive: true }),
      mkdir(path.join(root, "apps", "users", "dist"), { recursive: true }),
    ]);
    await Promise.all([
      writeFile(path.join(root, "config", "camille-apps.json"), JSON.stringify({
        catalogVersion: "1", applications: [{ id: "users", source: "apps/users", enabled: true, routePrefix: "/users", remoteName: "users", artifactName: "users", cachePolicy: "forever" }],
      })),
      writeFile(path.join(root, "config", "camille-build.json"), JSON.stringify({ assetOrigin: "https://assets.example.test", host: { id: "host", buildScript: "build" } })),
      writeFile(path.join(root, "apps", "users", "camille.manifest.json"), JSON.stringify({
        manifestVersion: "1.0.0", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entryType: "html",
        federation: { remoteName: "users", remoteEntry: "remoteEntry.js", exposedModule: "./microapp", remoteType: "script" },
        routes: [{ path: "/users", title: "Users" }], capabilities: [], cachePolicy: "retain",
      })),
      writeFile(path.join(root, "apps", "users", "dist", "index.html"), "<main>users</main>"),
      writeFile(path.join(root, "apps", "users", "dist", "remoteEntry.js"), "window.users = {};"),
    ]);
    const { generateProductionCatalog } = await import("../dist/production.js");
    await assert.rejects(generateProductionCatalog(root), /generated production manifest is invalid/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects an unsafe development application id", async () => {
  const root = await fixtureRoot();
  try {
    await writeProject(root, "../../outside");
    const { loadCamilleDevProject } = await import("../dist/project.js");
    await assert.rejects(loadCamilleDevProject(root), /Invalid application id/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
