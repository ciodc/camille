# Universal Camille Dev Tools Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `@camille/dev-tools` framework-neutral and close the review's safety, timeout, cache, release-validation, and test-gate gaps.

**Architecture:** Preserve the orchestrator, cache, catalog, and production modules. Extend the project contract with portable environment aliases, configurable host paths, application-owned validation commands, and declared fingerprint inputs. Validate normalized production artifacts with schema-core before writing.

**Tech Stack:** Node.js ESM, TypeScript, pnpm workspaces, Node test runner, `@camille/schema-core`.

## Global Constraints

- Preserve existing Vue-oriented configuration through defaults and declared aliases.
- Do not load framework configuration files from the generic package.
- Validate app IDs before pnpm filters or filesystem paths receive them.
- Hash only declared build inputs: build script, declared files, and declared environment variables.
- Every behavior change has a failing regression test before production code changes.

---

### Task 1: Portable project configuration and safe IDs

**Files:**

- Modify: `packages/dev-tools/src/project.ts`
- Create: `packages/dev-tools/test/universal-tooling.test.mjs`

**Interfaces:**

- Produces: `host.source`, `host.publicDirectory`, host/app `environment`, app `checkScript`, `fingerprintFiles`, and `fingerprintEnvironment`.

- [ ] **Step 1: Write the failing tests**

```js
await assert.rejects(loadCamilleDevProject(rootWithAppId("../../outside")), /Invalid application id/);
const project = await loadCamilleDevProject(rootWithPortableHost);
assert.equal(project.host.source, "hosts/portal");
assert.equal(project.host.publicDirectory, "static");
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: FAIL because IDs and portable fields are not validated or returned.

- [ ] **Step 3: Implement the minimum contract**

```ts
const isSafeApplicationId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);
```

Add typed portable fields, defaults matching the current layout, and
validation for string maps and arrays.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: PASS.

### Task 2: Framework-neutral process and catalog behavior

**Files:**

- Modify: `packages/dev-tools/src/orchestrator.ts`
- Modify: `packages/dev-tools/src/catalog.ts`
- Modify: `packages/dev-tools/bin/camille-dev.mjs`
- Modify: `packages/dev-tools/test/universal-tooling.test.mjs`

**Interfaces:**

- Consumes: portable project fields from Task 1.
- Produces: generic process environments, configurable host catalog output, application-owned checks, and declared remote-entry handling.

- [ ] **Step 1: Write failing portable-runtime tests**

```js
assert.deepEqual(resolveDevelopmentEnvironment({ VITE_CATALOG: "${CAMILLE_CATALOG_URL}" }, generic), {
  ...generic,
  VITE_CATALOG: generic.CAMILLE_CATALOG_URL
});
assert.match(await writeHostCatalog(portableProject, entries), /hosts\/portal\/static/);
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: FAIL because host locations and environment names are hard-coded.

- [ ] **Step 3: Implement portable launching**

```ts
const genericEnvironment = {
  CAMILLE_DEVELOPMENT: "true",
  CAMILLE_HOST_ORIGIN: project.host.origin,
  CAMILLE_CATALOG_URL: project.catalogPath
};
```

Resolve `${NAME}` only from generic and inherited environments. Run optional
`checkScript` commands instead of requiring `vue.config.js`. Preserve source
manifest `federation.remoteEntry` for live and cached artifacts.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: PASS.

### Task 3: Bounded readiness and cache-priority promotion

**Files:**

- Modify: `packages/dev-tools/src/ports.ts`
- Modify: `packages/dev-tools/src/cache/builder.ts`
- Modify: `packages/dev-tools/test/universal-tooling.test.mjs`

**Interfaces:**

- Produces: deadline-bounded `waitForHttp` and foreground promotion for queued shared cache work.

- [ ] **Step 1: Write failing reliability tests**

```js
await assert.rejects(waitForHttp(hangingServerUrl, undefined, 100), /Timed out/);
queue.request(app, fingerprint, "background");
await waitForQueuedState();
queue.request(app, fingerprint, "foreground");
assert.equal(queue.foregroundIds()[0], app.id);
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: readiness remains pending and the interactive request stays behind warmup work.

- [ ] **Step 3: Implement bounded polling and promotion**

```ts
const remaining = Math.max(1, deadline - Date.now());
const response = await fetch(url, { signal: AbortSignal.timeout(remaining) });
```

Keep a key-to-pending map. A foreground request moves an unstarted matching
background item to the foreground queue without creating a second promise or
moving an active build.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: PASS within the configured timeout.

### Task 4: Deterministic cache recipes and release validation

**Files:**

- Modify: `packages/dev-tools/src/cache/fingerprint.ts`
- Modify: `packages/dev-tools/src/production.ts`
- Modify: `packages/dev-tools/test/universal-tooling.test.mjs`

**Interfaces:**

- Produces: distinct digests for different declared build recipes and rejection of invalid normalized production manifests.

- [ ] **Step 1: Write failing cache and release tests**

```js
assert.notEqual(
  (await fingerprintApplication(root, { ...app, buildScript: "build:a" })).digest,
  (await fingerprintApplication(root, { ...app, buildScript: "build:b" })).digest
);
await assert.rejects(generateProductionCatalog(rootWithInvalidManifest), /generated production manifest is invalid/);
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: fingerprints are equal and invalid release data is written.

- [ ] **Step 3: Implement deterministic inputs and validation**

```ts
hash.update(`build-script\0${app.buildScript}\0`);
for (const name of app.fingerprintEnvironment) {
  hash.update(`environment/${name}\0${process.env[name] ?? ""}\0`);
}
```

Validate declared file paths stay within the project, hash their contents, and
run `validateIntegratedManifest(manifest)` before adding the manifest to the
write list.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- universal-tooling.test.mjs`

Expected: PASS.

### Task 5: Put coverage and documentation on the paved road

**Files:**

- Modify: `packages/dev-tools/package.json`
- Create: `packages/dev-tools/test/package-contract.test.mjs`
- Modify: `docs/local-microapp-development.md`
- Modify: `docs/developer-guide.md`

**Interfaces:**

- Produces: a package `test` script and consumer guidance for generic variables, aliases, non-default host paths, check scripts, and declared cache inputs.

- [ ] **Step 1: Write a failing package-gate test**

```js
assert.ok(packageJson.scripts.test, "dev-tools must expose a test script");
```

- [ ] **Step 2: Verify red**

Run: `node --test packages/dev-tools/test/package-contract.test.mjs`

Expected: FAIL because no test script exists.

- [ ] **Step 3: Add test command and docs**

```json
"test": "pnpm build && node --test test/*.test.mjs"
```

Document the portable contract and remove generic Vue-specific check claims.

- [ ] **Step 4: Run final verification**

Run: `pnpm --filter @camille/dev-tools test && pnpm --filter @camille/dev-tools typecheck && git diff --check`

Expected: all dev-tools tests and typecheck pass with no whitespace errors.

- [ ] **Step 5: Commit**

```bash
git add packages/dev-tools docs/local-microapp-development.md docs/developer-guide.md
git commit -m "feat: make dev-tools framework-neutral"
```
