# Independent Production Builds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Camille production commands build one named host or microapp at a time and generate independently deployable page-configuration artifacts without rebuilding or modifying the host.

**Architecture:** `@camille/dev-tools` owns generic target selection, manifest normalization, catalog generation, and artifact validation. The consuming project owns only `config/camille-apps.json`, `config/camille-build.json`, application scripts, and output/CDN origins. Catalog generation reads already-built remote output and writes a separate CI-publishable directory; it never copies a remote bundle into the host public directory.

**Tech Stack:** Node.js ESM, TypeScript, pnpm workspaces, Module Federation manifests.

## Global Constraints

- `camille-dev build` must require exactly one of `--app <id>` or `--host`.
- A build command may run prerequisite build commands needed by its selected target, but must never build every application.
- Generated catalog and manifest files are CI artifacts, not host source files.
- Remote URL origins come from consuming-project configuration and must be HTTPS in a production configuration.
- Preserve the existing dev-server commands and their local cache behavior.

---

### Task 1: Specify independent production configuration and CLI parsing

**Files:**

- Modify: `packages/dev-tools/src/production.ts`
- Modify: `packages/dev-tools/bin/camille-dev.mjs`
- Modify: `packages/dev-tools/test/runtime-recovery.test.mjs`

**Interfaces:**

- Consumes: `config/camille-apps.json` application metadata and `config/camille-build.json` target/output configuration.
- Produces: `buildProductionTarget(root, target)`, where `target` is `{ kind: "app"; id: string } | { kind: "host" }`.

- [ ] **Step 1: Write a failing command-level test**

```js
assert.throws(() => parseProductionTarget(["build"]), /requires exactly one of --app <application-id> or --host/);
assert.deepEqual(parseProductionTarget(["build", "--app", "users"]), { kind: "app", id: "users" });
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test packages/dev-tools/test/runtime-recovery.test.mjs`

Expected: FAIL because `parseProductionTarget` does not exist.

- [ ] **Step 3: Implement named target parsing and build dispatch**

```js
if (command === "build") {
  const target = parseProductionTarget(args);
  await buildProductionTarget(projectRoot, target);
}
```

`--app` resolves only an enabled catalog application. `--host` runs only `host.buildScript`; `--app` runs only that application's configured remote build script and declared prerequisites.

- [ ] **Step 4: Run the focused test to verify it passes**

Run: `node --test packages/dev-tools/test/runtime-recovery.test.mjs`

Expected: PASS.

### Task 2: Generate standalone page-config artifacts from built remotes

**Files:**

- Modify: `packages/dev-tools/src/production.ts`
- Modify: `packages/dev-tools/bin/camille-dev.mjs`
- Modify: `packages/dev-tools/test/runtime-recovery.test.mjs`

**Interfaces:**

- Consumes: built `<application.source>/dist`, each source `camille.manifest.json`, and configured `catalogOrigin`/`assetOrigin` values.
- Produces: `generateProductionCatalog(root, outputDirectory): Promise<number>` and `<outputDirectory>/catalog.json`, `<outputDirectory>/manifests/<id>.json`.

- [ ] **Step 1: Write a failing artifact-generation test**

```js
await generateProductionCatalog(projectRoot, outputDirectory);
const catalog = JSON.parse(await readFile(path.join(outputDirectory, "catalog.json"), "utf8"));
assert.equal(catalog.applications[0].manifest, "/manifests/users.json");
assert.equal(await stat(path.join(hostPublicDirectory, "camille-user")).catch(() => null), null);
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test packages/dev-tools/test/runtime-recovery.test.mjs`

Expected: FAIL because catalog generation still copies remote files into the host public directory.

- [ ] **Step 3: Implement pure catalog generation**

```ts
export async function generateProductionCatalog(root: string, outputDirectory?: string): Promise<number> {
  // Read and validate every enabled remote's built dist and manifest.
  // Write only catalog JSON and manifest JSON beneath outputDirectory.
  // Populate remote entry URLs from the configured asset origin; do not cp() dist.
}
```

Require every enabled remote to contain `dist/index.html` and its declared `remoteEntry` before emitting config. Generate integrity from those files. Use a versioned or explicit `catalogOutputDirectory`, defaulting to `dist/camille-page-config` outside the host source tree.

- [ ] **Step 4: Run the focused test to verify it passes**

Run: `node --test packages/dev-tools/test/runtime-recovery.test.mjs`

Expected: PASS.

### Task 3: Replace App aggregate scripts with thin named-target commands

**Files:**

- Modify: `config/camille-build.json`
- Modify: `package.json`
- Delete: `scripts/build-app-remotes.mjs`
- Delete: `scripts/prepare-app-remotes.mjs`
- Delete: `scripts/check-app-remotes.mjs`

**Interfaces:**

- Consumes: the Camille binary through the App workspace dependency.
- Produces: `build:app:host`, `build:app:app`, `generate:app-page-config`, and `check:app-page-config` scripts.

- [ ] **Step 1: Update the consuming-project production configuration**

```json
{
  "assetOrigin": "https://assets.example.invalid/camille",
  "catalogOutputDirectory": "dist/camille-page-config",
  "host": { "id": "app-manager-core", "buildScript": "build:dev" },
  "remoteBuildScript": "build:camille"
}
```

- [ ] **Step 2: Replace aggregate package scripts**

```json
{
  "build:app:host": "pnpm --filter '@camille/dev-tools...' build && camille-dev build --host --project-root .",
  "build:app:app": "pnpm --filter '@camille/dev-tools...' build && camille-dev build --project-root .",
  "generate:app-page-config": "pnpm --filter '@camille/dev-tools...' build && camille-dev generate-catalog --project-root ."
}
```

`pnpm build:app:app -- --app app-manager-user` builds exactly that app. Do not retain an alias that silently builds all remotes.

- [ ] **Step 3: Verify target isolation and catalog output**

Run:

```bash
pnpm build:app:app -- --app app-manager-user
pnpm generate:app-page-config
pnpm check:app-page-config
```

Expected: the build invokes only the user app and required runtime prerequisite; the generated catalog exists under `dist/camille-page-config`; no directory under `apps/app-manager-core/public` is created or updated by generation.

### Task 4: Document the CI release boundary

**Files:**

- Modify: `docs/local-microapp-development.md`
- Modify: `README.md`

**Interfaces:**

- Consumes: the finalized `camille-dev build`, `generate-catalog`, and `check-production` commands.
- Produces: copy-pasteable independent host, subapp, and page-config CI commands.

- [ ] **Step 1: Document the release sequence**

```text
Build one subapp → publish its assets → generate catalog → publish page config.
```

State explicitly that host deployments are not required for a compatible subapp release or page-config change.

- [ ] **Step 2: Verify documentation commands match the CLI**

Run: `node packages/dev-tools/bin/camille-dev.mjs`

Expected: the usage output lists every documented production command.

### Task 5: Run focused verification

**Files:**

- Verify only; no source changes required.

- [ ] **Step 1: Compile dev-tools**

Run: `pnpm --filter @camille/dev-tools build`

Expected: PASS.

- [ ] **Step 2: Run focused dev-tools tests**

Run: `node --test packages/dev-tools/test/runtime-recovery.test.mjs`

Expected: PASS.

- [ ] **Step 3: Check diff integrity**

Run:

```bash
git -C /workspace/camille diff --check
git -C /workspace/camille-app diff --check
```

Expected: no whitespace errors.
