# Dev Tools Maintainability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve `@camille/dev-tools` configuration diagnostics, CLI maintainability, lifecycle cleanup, and default-path documentation without changing its runtime contract.

**Architecture:** Keep production and development configuration files separate, but make their enabled application join one-to-one. Move all CLI semantics into a compiled `src/cli.ts` command table and retain the executable as an import-only shim. Extract orchestration lifecycle helpers and make signal registration explicitly disposable.

**Tech Stack:** TypeScript 7, Node.js `parseArgs`, Node test runner, pnpm workspaces.

## Global Constraints

- Keep `config/camille-apps.json` and `config/camille-dev-apps.json` separate.
- Keep `camille-dev all` all-live and cache-free.
- Preserve generated loopback ports and the existing `CAMILLE_*` environment contract.
- Keep compiled Node tests as the dev-tools integration test tier.

---

### Task 1: Validate the production/development application join

**Files:**

- Modify: `packages/dev-tools/src/project.ts`
- Modify: `packages/dev-tools/test/universal-tooling.test.mjs`

**Interfaces:**

- Produces: `loadCamilleDevProject(root)` rejects enabled production applications missing a development entry and duplicate production IDs.

- [ ] **Step 1: Write failing tests**

```js
await assert.rejects(loadCamilleDevProject(root), /enabled production application is missing development configuration: inventory/);
```

Add a second fixture with duplicate enabled production IDs and assert `/Duplicate enabled production application id: users/`.

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="production application"`

Expected: FAIL because the current loader silently creates a map and ignores a production-only entry.

- [ ] **Step 3: Implement the join guard**

Build a checked `prodById` map from enabled entries, then compare its IDs with the validated development IDs after the development loop. Throw the exact error above for every missing development entry.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="production application"`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dev-tools/src/project.ts packages/dev-tools/test/universal-tooling.test.mjs
git commit -m "feat: validate dev tools config joins"
```

### Task 2: Replace the executable dispatcher with a compiled command table

**Files:**

- Create: `packages/dev-tools/src/cli.ts`
- Modify: `packages/dev-tools/src/index.ts`
- Modify: `packages/dev-tools/bin/camille-dev.mjs`
- Modify: `packages/dev-tools/test/runtime-recovery.test.mjs`

**Interfaces:**

- Produces: `runCamilleDevCli(args: string[], workingDirectory?: string): Promise<void>` and `parseProductionTarget(positionals: string[]): ProductionTarget`.

- [ ] **Step 1: Write failing CLI tests**

```js
assert.deepEqual(parseProductionTarget(["--app=users"]), { kind: "app", id: "users" });
await assert.rejects(runCamilleDevCli(["all", "--unknown"], root), /Unknown option: --unknown/);
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="CLI"`

Expected: FAIL because CLI parsing only exists in the executable and does not support equals-form options.

- [ ] **Step 3: Implement CLI module**

Use `parseArgs` for `project-root`, `app`, and `help`. Define commands in one table with `usage` and `run`. Move checks, cache actions, and build dispatch into the module. Export the parser via `src/index.ts`; make the bin invoke only `runCamilleDevCli(process.argv.slice(2))`.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="CLI"`

Expected: PASS, and `node packages/dev-tools/bin/camille-dev.mjs --help` exits successfully.

- [ ] **Step 5: Commit**

```bash
git add packages/dev-tools/src/cli.ts packages/dev-tools/src/index.ts packages/dev-tools/bin/camille-dev.mjs packages/dev-tools/test/runtime-recovery.test.mjs
git commit -m "refactor: move dev tools CLI into source"
```

### Task 3: Decompose lifecycle and dispose signal listeners

**Files:**

- Modify: `packages/dev-tools/src/orchestrator.ts`
- Modify: `packages/dev-tools/test/runtime-recovery.test.mjs`

**Interfaces:**

- Produces: `installDevelopmentSignalHandlers(stop, processLike): () => void`.
- Consumes: a stop function and an object with `once`/`removeListener` methods.

- [ ] **Step 1: Write failing listener-cleanup test**

```js
const dispose = installDevelopmentSignalHandlers(async () => undefined, processLike);
dispose();
assert.deepEqual(processLike.removed, ["SIGINT", "SIGTERM"]);
```

- [ ] **Step 2: Verify red**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="signal handlers"`

Expected: FAIL because no disposable signal-registration helper exists.

- [ ] **Step 3: Implement minimal lifecycle helpers**

Extract app selection, cache/gateway preparation, catalog publication, and signal registration into named functions. Keep `startDevelopmentLocked` as the sequencing owner; call the returned signal disposer in its `finally` before process/session cleanup.

- [ ] **Step 4: Verify green**

Run: `pnpm --filter @camille/dev-tools test -- --test-name-pattern="signal handlers"`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dev-tools/src/orchestrator.ts packages/dev-tools/test/runtime-recovery.test.mjs
git commit -m "refactor: clean up development lifecycle handlers"
```

### Task 4: Document the simple path and remove the brittle test

**Files:**

- Delete: `packages/dev-tools/test/package-contract.test.mjs`
- Modify: `docs/local-microapp-development.md`
- Modify: `README.md`

**Interfaces:**

- Documents: `camille-dev all` as all-live/no-cache; `camille-dev app --app <id>` as selected-live/cached optimization.

- [ ] **Step 1: Remove the hard-coded script test**

Delete the exact script-string assertion; CLI behavior is covered by Task 2 tests.

- [ ] **Step 2: Lead documentation with all-live development**

Document `all` before selected-app development and state that it starts every configured app without the cache gateway.

- [ ] **Step 3: Run complete focused verification**

Run: `pnpm --filter @camille/dev-tools test && pnpm --filter @camille/dev-tools typecheck`

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/dev-tools/test/package-contract.test.mjs docs/local-microapp-development.md README.md
git commit -m "docs: lead with all-live dev tools workflow"
```

## Self-Review

- Spec coverage: Task 1 covers config diagnostics; Task 2 covers CLI boundary and parsing; Task 3 covers decomposition and listener cleanup; Task 4 covers default-path docs and brittle test removal.
- Placeholder scan: no TODO/TBD or unspecified implementation actions remain.
- Type consistency: Task 2 exports CLI parser symbols; Task 3 independently exports the signal disposer without CLI coupling.
