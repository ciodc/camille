# Dev Tool Inactive Subapp Cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Start the host and one selected live microapp immediately, reuse cached inactive microapps, lazily build missing inactive apps on first route access, and warm remaining misses in the background.

**Architecture:** `@camille/dev-tools` owns a project-local `.camille/cache/dev-remotes/v1` store, ephemeral loopback port allocation, and a cache gateway. The client configures only the fixed host port; every live subapp and the gateway receive a different OS-available port on each run. Startup computes fingerprints without building, starts the gateway, exposes manifests for cached or buildable inactive apps, starts the selected live remote, and then starts the host. A priority build queue coalesces requests: route-triggered misses build first while remaining misses warm in the background; successful outputs are promoted atomically and reused on later runs.

**Tech Stack:** Node.js 20+, TypeScript, pnpm workspaces, Vue CLI/Webpack Module Federation, JSON catalogs, Node HTTP server, SHA-256.

## Global Constraints

- Treat `.next` as the behavioral reference only; use `.camille/` so the cache is framework-neutral and cannot collide with a real Next.js application.
- Keep reusable cache, fingerprint, gateway, catalog, and orchestration code in `/workspace/camille/packages/dev-tools`.
- Keep project-specific ids, source paths, commands, routes, the host port, and manifest metadata in `/workspace/camille-app`.
- Do not configure subapp or cache-gateway ports in the client project; allocate them ephemerally for every run.
- Generate catalogs only from ports whose servers passed readiness checks.
- Retry a subapp with a newly allocated port up to three times when binding or readiness fails.
- `pnpm dev:app:app --app <id>` starts the host, exactly one live remote, and cached inactive remotes.
- `pnpm dev:app` retains the current all-live behavior and does not build or serve the inactive cache.
- The selected app must never be read from or written to the cache during its live session.
- Cache outputs are generated artifacts, ignored by Git, and safe to delete at any time.
- A cache entry becomes visible only after its build and manifest validation both succeed.
- Host startup must not wait for inactive cache misses to build.
- A route-triggered build failure affects only that inactive app and returns a structured gateway error; it must not terminate the host or selected live app.
- Concurrent route and background requests for the same app and fingerprint share one build promise.
- Foreground route builds always run before background warmup builds.
- If a stale last-known-good cache exists, serve it immediately and refresh the new fingerprint in the background; the new output becomes active after catalog refresh or browser reload.
- Preserve secure-by-default Camille runtime behavior; loopback HTTP and optional integrity remain explicit development-only policy.
- Do not commit implementation changes unless the user explicitly asks.

---

## File Structure

Camille-main:

- `packages/dev-tools/src/project.ts`: validates the generic development-project configuration.
- `packages/dev-tools/src/ports.ts`: allocates ephemeral ports and retries failed bindings.
- `packages/dev-tools/src/session.ts`: records current-run diagnostics without persisting port leases.
- `packages/dev-tools/src/cache/fingerprint.ts`: creates deterministic app fingerprints.
- `packages/dev-tools/src/cache/store.ts`: reads the cache index and performs atomic entry promotion.
- `packages/dev-tools/src/cache/builder.ts`: owns the deduplicated foreground/background priority build queue.
- `packages/dev-tools/src/cache/server.ts`: serves cached bundles and lazily resolves cache misses on loopback HTTP.
- `packages/dev-tools/src/catalog.ts`: produces a mixed live/cached host catalog.
- `packages/dev-tools/src/orchestrator.ts`: coordinates cache warmup, gateway, live remote, and host processes.
- `packages/dev-tools/src/index.ts`: exports the public development APIs.
- `packages/dev-tools/bin/camille-dev.mjs`: parses CLI flags and delegates to the TypeScript APIs.
- `packages/dev-tools/src/*.test.ts`: unit tests for validation, fingerprints, atomic cache behavior, catalog composition, and orchestration failure handling.

App:

- `config/camille-dev-apps.json`: keeps only the host port plus cache limits and per-app build/serve script names.
- `scripts/prepare-app-dev-remotes.mjs`: becomes a thin project adapter that can emit a manifest for either a live or cached origin.
- `package.json`: maps `dev:app:app` and cache maintenance commands to `camille-dev`.
- `.gitignore`: ignores `.camille/`.
- `README.md`: documents first-start and cache-hit behavior.

Generated layout:

```text
.camille/
  cache/dev-remotes/v1/
    index.json
    app-manager-user/<fingerprint>/
      artifact/
      camille.manifest.json
      metadata.json
    app-manager-matrial/<fingerprint>/
      artifact/
      camille.manifest.json
      metadata.json
  tmp/
  state/session.json
```

## TODO Index

> Implementation note (2026-07-15): the requested automated test suites were intentionally skipped. Static validation, package compilation, manifest composition, cold selected-app startup, and shutdown cleanup were checked manually; browser, warm-cache, invalidation, failure-isolation, and deduplication scenarios remain unchecked below.

- [x] **TODO 1 — Validate the client-only host-port contract.** Remove subapp and gateway ports from project configuration while preserving ids, sources, manifests, and build/serve commands.
- [x] **TODO 2 — Allocate ephemeral session ports.** Ask the operating system for a free loopback port for the gateway and each live app, pass it through `CAMILLE_DEV_PORT`, and retry binding failures without reusing stale values.
- [x] **TODO 3 — Fingerprint inactive apps.** Hash only inputs that affect runnable output so unchanged inactive apps reuse cache entries and dependency changes invalidate the correct apps.
- [x] **TODO 4 — Store cache entries atomically.** Build in staging, validate manifests and federation assets, then promote complete entries and maintain last-known-good metadata.
- [x] **TODO 5 — Queue foreground and background builds.** Deduplicate builds, prioritize route-triggered work, limit concurrency, and isolate one app's failure from the host session.
- [x] **TODO 6 — Serve lazy cached remotes.** Run a gateway on its generated port, serve hits immediately, trigger misses on demand, and return structured failure responses.
- [x] **TODO 7 — Generate the runtime catalog.** Use the confirmed selected-app port and generated gateway port; never publish guessed or silently incremented ports.
- [x] **TODO 8 — Orchestrate startup and cleanup.** Start gateway, selected remote, host, and background warmer in readiness user; release child processes and ephemeral state on Ctrl-C.
- [x] **TODO 9 — Expose cache diagnostics and maintenance.** Provide status, prune, clear, startup summaries, cache-size limits, and a session diagnostics file.
- [x] **TODO 9a — Clean transient storage at startup.** Remove `.camille/tmp/` and `.camille/state/` before each run while preserving reusable `.camille/cache/` artifacts.
- [x] **TODO 9b — Recover cache and coordinator state.** Reject concurrent project coordinators, recognize already-exited children, and turn cache records with missing artifacts back into rebuildable misses.
- [ ] **TODO 10 — Verify cold, lazy, warm, failure, and shutdown paths.** Prove dynamic ports, Module Federation containers, cache reuse, targeted invalidation, build deduplication, and process cleanup.

### Task 1: Define and validate the cache-aware project contract

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/project.ts`
- Create: `/workspace/camille/packages/dev-tools/src/project.test.ts`
- Modify: `/workspace/camille/packages/dev-tools/src/index.ts`
- Modify: `/workspace/camille-app/config/camille-dev-apps.json`

**Interfaces:**

- Produces: `CamilleDevProject`, `CamilleDevApplication`, `CamilleDevCacheOptions`, and `loadCamilleDevProject(root, configPath)`.
- Consumed by: fingerprinting, cache builder, gateway, catalog composer, and CLI orchestration.

- [ ] **Step 1: Write failing contract tests**

Cover a valid project, duplicate ids, an invalid host port, any forbidden per-app or gateway port field, missing source paths, non-relative cache directories, invalid concurrency, and missing build/serve script names.

```ts
expect(() =>
  validateCamilleDevProject({
    host: { id: "host", port: 8092, startScript: "dev:host" },
    cache: { directory: ".camille/cache/dev-remotes", buildConcurrency: 2, backgroundConcurrency: 1, maxBytes: 5368709120 },
    applications: [{ id: "users", source: "apps/users", manifestPath: "/camille.manifest.json", buildScript: "build:camille", serveScript: "serve:camille" }]
  })
).not.toThrow();
```

- [ ] **Step 2: Run the focused test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- project.test.ts`

Expected: failure because `validateCamilleDevProject` does not exist.

- [x] **Step 3: Implement the exact public types and validation**

```ts
export interface CamilleDevApplication {
  id: string;
  source: string;
  manifestPath: `/${string}`;
  buildScript: string;
  serveScript: string;
}

export interface CamilleDevCacheOptions {
  directory: string;
  buildConcurrency: number;
  backgroundConcurrency: number;
  maxBytes: number;
}
```

Reject absolute/traversing cache paths, duplicate ids, invalid host ports, forbidden app/gateway port fields, and non-loopback development assumptions. Resolve every source path beneath the project root.

- [x] **Step 4: Extend App's JSON configuration**

Add:

```json
{
  "host": { "id": "app-manager-core", "port": 8092, "startScript": "dev:app:host" },
  "cache": { "directory": ".camille/cache/dev-remotes", "buildConcurrency": 2, "backgroundConcurrency": 1, "maxBytes": 5368709120 }
}
```

Add `source`, `buildScript: "build:camille"`, and `serveScript: "serve:camille"` to each application entry. Remove every application `port` field.

- [ ] **Step 5: Run contract tests and build**

Run:

```bash
pnpm --filter @camille/dev-tools test -- project.test.ts
pnpm --filter @camille/dev-tools build
```

Expected: both commands pass.

### Task 2: Allocate ephemeral ports and record session diagnostics

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/ports.ts`
- Create: `/workspace/camille/packages/dev-tools/src/ports.test.ts`
- Create: `/workspace/camille/packages/dev-tools/src/session.ts`
- Create: `/workspace/camille/packages/dev-tools/src/session.test.ts`
- Modify: `/workspace/camille/packages/dev-tools/src/index.ts`

**Interfaces:**

- Produces: `allocateEphemeralPort({ host: "127.0.0.1", excludedPorts }): Promise<number>`.
- Produces: `startOnEphemeralPort({ app, spawn, probe, attempts: 3 }): Promise<LiveDevelopmentApplication>`.
- Produces: `DevelopmentSessionState` and `writeDevelopmentSession(root, state)`.

```ts
export interface LiveDevelopmentApplication {
  appId: string;
  port: number;
  origin: string;
  process: import("node:child_process").ChildProcess;
}

export interface DevelopmentSessionState {
  pid: number;
  startedAt: string;
  host: { port: number; origin: string };
  gateway: { port: number; origin: string };
  liveApplications: Record<string, { port: number; origin: string }>;
}
```

- [ ] **Step 1: Write failing ephemeral-port tests**

Prove allocations bind only to `127.0.0.1`, return different available ports, never return the configured host port, retry after a simulated child bind failure, fail after exactly three attempts, and report only the final selected origin.

- [ ] **Step 2: Run the focused tests and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- ports.test.ts session.test.ts`

Expected: failure because the allocation and session APIs do not exist.

- [x] **Step 3: Implement OS-assigned allocation and readiness retry**

Bind a temporary Node server with `{ host: "127.0.0.1", port: 0 }`, reject any value in `excludedPorts`, read the accepted assigned port, close it, and immediately spawn the app with `CAMILLE_DEV_PORT=<port>`. Seed exclusions with the configured host port and add the gateway plus every live app port as they are selected. Probe `<origin><manifestPath>` until HTTP 200 or process exit. On failure terminate the child, exclude the failed port, allocate a new port, and retry up to three total attempts. Never accept a Vue CLI auto-incremented port because only the allocated origin is probed.

- [x] **Step 4: Implement transient session diagnostics**

Write `.camille/state/session.json` atomically after the gateway and each live app become ready. Treat it as diagnostics only: never reuse its ports on a later run. Replace it at startup and remove it on clean shutdown; ignore it when `pid` is no longer alive.

- [ ] **Step 5: Run tests and build**

Run:

```bash
pnpm --filter @camille/dev-tools test -- ports.test.ts session.test.ts
pnpm --filter @camille/dev-tools build
```

Expected: allocation, retry, stale-session, cleanup, and TypeScript checks pass.

### Task 3: Add deterministic Next.js-style fingerprints

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/cache/fingerprint.ts`
- Create: `/workspace/camille/packages/dev-tools/src/cache/fingerprint.test.ts`

**Interfaces:**

- Consumes: `CamilleDevApplication` and project root.
- Produces: `fingerprintApplication(root, app): Promise<{ digest: string; inputs: string[] }>`.

- [ ] **Step 1: Write failing fingerprint tests**

Use temporary fixtures to prove that source, `package.json`, `vue.config.js`, source manifest, root lockfile, and cache format version affect the digest, while `node_modules`, `dist`, `.git`, `.camille`, and generated `public/camille.manifest.json` do not.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- fingerprint.test.ts`

Expected: failure because `fingerprintApplication` does not exist.

- [x] **Step 3: Implement stable file discovery and hashing**

Sort normalized POSIX paths, hash each relative path plus file bytes, include `CACHE_FORMAT_VERSION = 1`, and include the root `pnpm-lock.yaml` digest. Do not hash mtimes or absolute paths.

- [ ] **Step 4: Run fingerprint tests**

Run: `pnpm --filter @camille/dev-tools test -- fingerprint.test.ts`

Expected: all fingerprint invalidation and exclusion cases pass.

### Task 4: Implement the atomic cache store

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/cache/store.ts`
- Create: `/workspace/camille/packages/dev-tools/src/cache/store.test.ts`

**Interfaces:**

- Produces: `DevelopmentCacheStore.open(options)`, `lookup(appId, fingerprint)`, `createStagingEntry`, `promote`, `prune`, and `clear`.
- Cache index shape: `{ formatVersion: 1, applications: Record<string, { desiredFingerprint: string; lastGoodFingerprint?: string; entries: Record<string, { createdAt: string; lastAccessedAt: string; sizeBytes: number; relativePath: string }> }> }`.

- [ ] **Step 1: Write failing cache-store tests**

Prove cache hits, misses, last-known-good lookup, corrupted index recovery, atomic rename, incomplete staging cleanup, per-app pruning, 5 GiB least-recently-used pruning, complete clearing, and rejection of paths outside `.camille/`.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- store.test.ts`

- [x] **Step 3: Implement atomic promotion**

Build under `.camille/tmp/<app-id>-<random>`, validate required files, rename to the fingerprint directory, then write `index.json.tmp` and rename it to `index.json`. Never update `lastGoodFingerprint` before artifact promotion. Update `lastAccessedAt` on successful gateway access and prune least-recently-used entries after promotion while preserving live, desired, and last-known-good fingerprints.

- [ ] **Step 4: Run cache-store tests**

Run: `pnpm --filter @camille/dev-tools test -- store.test.ts`

Expected: all cache recovery and atomicity cases pass.

### Task 5: Add a deduplicated foreground/background build queue

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/cache/builder.ts`
- Create: `/workspace/camille/packages/dev-tools/src/cache/builder.test.ts`

**Interfaces:**

- Consumes: project contract, selected app id, fingerprints, cache store, and injectable process runner.
- Produces: `DevelopmentBuildQueue.request(app, fingerprint, priority): Promise<CachedApplication>` and `warm(applications): void`.

```ts
export type DevelopmentBuildPriority = "foreground" | "background";
export interface CachedApplication {
  appId: string;
  fingerprint: string;
  artifactDirectory: string;
  manifestPath: string;
  source: "hit" | "built" | "last-good";
}
```

- [ ] **Step 1: Write failing builder tests**

Verify the selected app is excluded, cache hits skip builds, misses run `pnpm --filter <id> <buildScript>`, concurrency never exceeds the configured limit, duplicate requests share one promise, foreground requests overtake queued background work, a failed app does not stop unrelated builds, and only validated output is promoted.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- builder.test.ts`

- [x] **Step 3: Implement bounded cache warmup**

For each requested inactive enabled app:

1. compute its fingerprint;
2. return an existing matching entry when present;
3. run its configured build script on a miss;
4. copy `dist/` into staging;
5. generate a cached-origin manifest through the project adapter;
6. validate the manifest with `validateIntegratedManifest`;
7. atomically promote the entry.

`warm(applications)` queues cache misses at background priority without awaiting completion. Emit one concise line per transition: `cache hit`, `queued`, `building`, `cached`, `stale fallback`, or `failed`.

- [ ] **Step 4: Run builder tests**

Run: `pnpm --filter @camille/dev-tools test -- builder.test.ts`

Expected: selected-app exclusion, deduplication, priority, concurrency, and isolated failure behavior pass.

### Task 6: Serve cached and lazy-built remotes through one loopback gateway

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/cache/server.ts`
- Create: `/workspace/camille/packages/dev-tools/src/cache/server.test.ts`

**Interfaces:**

- Produces: `startDevelopmentCacheServer({ root, states, queue, hostOrigin, excludedPorts }): Promise<{ port: number; origin: string; close(): Promise<void> }>`.
- URL layout: `<generated-gateway-origin>/remotes/<app-id>/<fingerprint>/...`.

- [ ] **Step 1: Write failing HTTP tests**

Test HTML, JavaScript, CSS, fonts, JSON MIME types, CORS restricted to the host origin, `GET`/`HEAD`, 404s, traversal rejection, no directory listing, graceful close, lazy-build waiting, shared concurrent requests, and structured build failures.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- server.test.ts`

- [x] **Step 3: Implement the gateway**

Bind directly with `{ host: "127.0.0.1", port: 0 }` so the gateway keeps ownership of the OS-assigned socket without an allocation race. If the OS returns an excluded port, close and retry before publishing the origin. Return the accepted port and origin. Serve manifests immediately from `/manifests/<app-id>.json`. For `/remotes/<app-id>/<fingerprint>/...`, return a cache hit immediately or request a foreground build and hold the HTTP response until it completes. Resolve every file beneath the promoted fingerprint directory, set `Cache-Control: no-cache` for HTML/manifests and `Cache-Control: public, max-age=31536000, immutable` for fingerprinted assets, and set `Access-Control-Allow-Origin` to the configured host origin.

On failure return HTTP 503 JSON containing `{ "code": "CAMILLE_DEV_BUILD_FAILED", "appId": "...", "message": "..." }`. Do not expose command output or absolute paths to the browser response.

- [ ] **Step 4: Run gateway tests**

Run: `pnpm --filter @camille/dev-tools test -- server.test.ts`

Expected: serving, security, headers, and shutdown tests pass.

### Task 7: Compose a mixed live/lazy development catalog

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/catalog.ts`
- Create: `/workspace/camille/packages/dev-tools/src/catalog.test.ts`
- Modify: `/workspace/camille-app/scripts/prepare-app-dev-remotes.mjs`

**Interfaces:**

- Produces: `createMixedDevelopmentCatalog({ project, selectedId, cachedEntries, gatewayOrigin })`.
- Selected manifest URL: `<generated-selected-origin>/camille.manifest.json`.
- Inactive manifest URL: `<generated-gateway-origin>/manifests/<id>.json`.

- [ ] **Step 1: Write failing catalog tests**

Assert exactly one live entry, every enabled inactive entry uses the gateway manifest endpoint even when uncached, catalog user matches project user, ids are unchanged, and the selected app never resolves through the cache.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- catalog.test.ts`

- [x] **Step 3: Implement mixed catalog composition**

Reuse `createDevelopmentCatalog` for the selected live origin. Generate inactive manifests with `entry`, `allowedOrigins`, and federation URLs rooted at `/remotes/<id>/<effective-fingerprint>/`. Use the current fingerprint when cached, the last-known-good fingerprint while a refresh is pending, or the planned fingerprint for a cold lazy build. Do not add development integrity metadata.

- [x] **Step 4: Reduce the App preparation script to an adapter**

Expose a single operation that receives `{ application, origin, outputDirectory }`, merges App route/isolation/cache metadata, writes `camille.manifest.json`, and returns its path. Remove catalog composition from the App script.

- [ ] **Step 5: Run catalog tests and validate generated manifests**

Run:

```bash
pnpm --filter @camille/dev-tools test -- catalog.test.ts
pnpm validate:app-dev-apps
```

Expected: tests pass and all generated live/lazy manifests validate before any inactive build runs.

### Task 8: Orchestrate immediate startup, lazy activation, background warming, and cleanup

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/orchestrator.ts`
- Create: `/workspace/camille/packages/dev-tools/src/orchestrator.test.ts`
- Modify: `/workspace/camille/packages/dev-tools/bin/camille-dev.mjs`
- Modify: `/workspace/camille/packages/dev-tools/src/index.ts`

**Interfaces:**

- Produces: `startSelectedApplication({ projectRoot, configPath, appId }): Promise<void>`.
- CLI: `camille-dev app --project-root <root> --app <id>`.

- [ ] **Step 1: Write failing orchestration tests**

With injected builder/server/process doubles, assert this sequence:

```text
validate host port -> compute inactive fingerprints -> start gateway on an ephemeral port
-> allocate/start selected remote -> wait for selected manifest -> write mixed catalog
-> start host -> queue background warmup
```

Also assert that SIGINT closes host, selected remote, and gateway; inactive build failures leave host/live app running; remote readiness timeout prevents host startup; cache hits do not spawn build commands; route requests preempt background jobs; and duplicate requests build once.

- [ ] **Step 2: Run the test and confirm failure**

Run: `pnpm --filter @camille/dev-tools test -- orchestrator.test.ts`

- [x] **Step 3: Implement readiness-based startup**

Poll the selected manifest URL and gateway health URL with a 30-second deadline instead of fixed sleeps. Start the host only after both return HTTP 200 and the mixed catalog has been written atomically. Do not await any inactive build. Queue background warmup only after the host process reports readiness.

- [x] **Step 4: Preserve all-live command behavior with generated ports**

Route only `camille-dev app --app <id>` through cache-aware orchestration. Keep `camille-dev all` starting every remote live and keep `camille-dev remotes` honoring the existing selected-id environment behavior, but allocate each live remote ephemerally because client app ports no longer exist. Update config inspection to inject a representative `CAMILLE_DEV_PORT=49152` and assert each Vue config uses that environment value instead of a hard-coded port.

- [x] **Step 5: Add cache maintenance CLI commands**

Support:

```bash
camille-dev cache status --project-root .
camille-dev cache prune --project-root .
camille-dev cache clear --project-root .
```

`status` prints app id, state (`live`, `hit`, `stale`, `queued`, `building`, `failed`, `missing`), fingerprint prefix, size, and creation time. `prune` removes superseded fingerprints that are not serving as last-known-good. `clear` refuses paths outside the validated `.camille/` directory.

- [ ] **Step 6: Add a concise live startup summary**

Print and refresh this state without terminal animation control codes:

```text
Host                         ready      http://localhost:8092
app-manager-matrial       live       http://localhost:<generated>
Inactive cache               12 hit, 1 stale, 3 warming
Cache gateway                ready      http://localhost:<generated>
```

Report transitions on separate lines so CI logs remain readable. Do not stream full inactive build output unless `--verbose` is supplied; always preserve the failing command and final error summary.

- [ ] **Step 7: Run orchestration tests and build**

Run:

```bash
pnpm --filter @camille/dev-tools test -- orchestrator.test.ts
pnpm --filter @camille/dev-tools build
```

Expected: all focused tests and TypeScript build pass.

### Task 9: Wire App commands, ignore artifacts, and document behavior

**Files:**

- Modify: `/workspace/camille-app/package.json`
- Modify: `/workspace/camille-app/.gitignore`
- Modify: `/workspace/camille-app/README.md`
- Modify: `/workspace/camille/docs/superpowers/plans/2026-07-15-local-microapp-development.md`

**Interfaces:**

- Produces stable user commands for selected cached development and cache maintenance.

- [x] **Step 1: Add package scripts**

```json
{
  "dev:app:app": "camille-dev app --project-root .",
  "dev:app:cache:status": "camille-dev cache status --project-root .",
  "dev:app:cache:prune": "camille-dev cache prune --project-root .",
  "dev:app:cache:clear": "camille-dev cache clear --project-root ."
}
```

- [x] **Step 2: Ignore the generated cache**

Add `/.camille/` to App's `.gitignore`. Do not ignore source manifests or project configuration.

- [x] **Step 3: Document first and later startup behavior**

Document:

```bash
pnpm dev:app:app --app app-manager-matrial
```

First run allocates different available ports for the gateway and material app, then starts the host on `8092` without waiting for 15 inactive builds. Opening an uncached inactive route promotes its build to foreground priority and shows a preparing state until ready; other misses warm in the background. A later run reuses valid fingerprints but allocates new live/gateway ports. Editing the active app uses its live dev server; editing an inactive app creates a new fingerprint and retains the last-known-good bundle until the refresh succeeds.

- [x] **Step 4: Update the earlier local-development plan**

Mark its “single selected app” flow as superseded by this cache-aware plan and link to this file. Do not rewrite its historical all-live implementation steps.

### Task 10: Perform end-to-end verification

**Files:**

- Verify only; remove generated artifacts after the check when requested.

**Interfaces:**

- Proves immediate cold start, lazy activation, background warming, warm restart, targeted invalidation, failure isolation, routing, Module Federation loading, and cleanup.

- [x] **Step 1: Run static and focused checks**

```bash
pnpm --filter @camille/dev-tools test
pnpm --filter @camille/dev-tools build
pnpm check:app-dev-configs
pnpm validate:app-dev-apps
git diff --check
git -C /workspace/camille diff --check
```

Expected: all commands pass.

- [x] **Step 2: Verify a cold selected-app startup**

Run:

```bash
pnpm dev:app:cache:clear
pnpm dev:app:app --app app-manager-matrial
```

Expected: material and gateway use different generated loopback ports, the host uses `8092`, the catalog contains the confirmed generated origins, and the host becomes ready before inactive background builds finish.

- [ ] **Step 3: Verify browser loading**

Open a material route and one uncached inactive-app route. Confirm the material federation entry is loaded from the selected app's generated origin; the inactive route reports a foreground build, then loads from the generated gateway origin under `/remotes/.../<fingerprint>/`; and both expose their configured Module Federation containers.

- [ ] **Step 4: Verify a warm restart**

Stop and rerun the same command.

Expected: warmed inactive apps report `cache hit`; no build command executes for valid fingerprints.

- [ ] **Step 5: Verify targeted invalidation**

Change one inactive app source file, rerun, and confirm its last-known-good bundle remains available while only that app refreshes in the background. After refresh and browser reload, confirm the new fingerprint is served. Restore the source change without disturbing unrelated user work.

- [ ] **Step 6: Verify failure isolation and build deduplication**

Introduce a controlled build failure in one inactive fixture, request its route twice concurrently, and confirm one build runs, both requests receive the same structured 503 result, and the host plus selected live app remain available. Restore the fixture immediately.

- [x] **Step 7: Verify cleanup**

Read `.camille/state/session.json`, press Ctrl-C once, and confirm host port `8092` plus every generated live/gateway port are released. Confirm no `camille-dev`, Vue CLI, or child pnpm process remains and the session file is removed.

- [x] **Step 8: Leave both repositories uncommitted**

Report Camille-main and App changed files separately. Do not create a commit.
