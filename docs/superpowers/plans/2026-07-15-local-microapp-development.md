# Local Microapp Development Implementation Plan

> **Superseded selected-app flow:** The original fixed-port selected-app development path is superseded by the cache-aware generated-port design in [Dev Tool Inactive Subapp Cache](2026-07-15-dev-tool-inactive-subapp-cache.md). This document remains the historical record for the all-live implementation.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run the App host and all 16 Camille remotes from local development servers without building or copying production bundles.

**Architecture:** Camille gains an explicit development transport policy: schema validation structurally accepts loopback HTTP and manifests without mutable digests, while remote loaders remain secure by default and relax those checks only when the host opts in. `@camille/host-config` creates a standard catalog whose manifest URLs point directly at each subapp server. App owns the port inventory, generated development manifests, Vue CLI commands, and process orchestration.

**Tech Stack:** TypeScript, Node.js ESM, pnpm 9.15.9, Vue CLI, Webpack Module Federation.

## Global Constraints

- Camille source and reusable development behavior live only in `/workspace/camille`.
- App-specific ids, ports, routes, Vue CLI settings, and orchestration live only in `/workspace/camille-app`.
- The default Camille loader continues to require HTTPS and integrity metadata.
- Development relaxation requires both `allowInsecureLoopback: true` and `integrity: "optional"`; it accepts only `localhost` or `127.0.0.1` HTTP URLs with explicit ports.
- Production `build:app`, `build:app-remotes`, and `prepare:app-remotes` remain unchanged.
- Do not commit changes and do not run automated test suites. Builds, static validation, and manual browser verification are allowed.

---

## File Structure

Camille-main:

- `packages/schema-core/src/microapp-schema.ts`: allows development-shaped manifests structurally; runtime policy remains the security boundary.
- `packages/module-loader/src/index.ts`: adds explicit transport and integrity policy to manifest and module loaders.
- `packages/host-config/src/development.ts`: validates development entries and produces a standard catalog plus allowed origins.
- `packages/host-config/src/index.ts`: re-exports the development API without a circular runtime import.

App:

- `config/camille-dev-apps.json`: exact host origin, catalog path, 16 ids, ports, and manifest paths.
- `scripts/validate-app-dev-apps.mjs`: validates inventory against `camille-apps.json`.
- `scripts/prepare-app-dev-remotes.mjs`: writes one ignored manifest into each subapp's `public/` and one ignored host catalog.
- `/dev-tools camille-dev check-configs`: statically verifies the effective Vue CLI development configuration for all 16 apps.
- `/dev-tools` process API: shared detached-process-group spawning and cleanup.
- `/dev-tools camille-dev remotes`: starts the 16 subapp servers.
- `/dev-tools camille-dev all`: starts host and remote groups together.
- `apps/app-manager-core/src/camille/catalog.js`: loads cross-origin dev manifests from a trusted host catalog.
- `apps/app-manager-core/src/camille/manifest.js`: passes explicit development transport policy to Camille.
- `apps/app-manager-core/src/camille/kernel.js`: selects the dev catalog and optional-integrity loader only from explicit build-time flags.
- 16 subapp `package.json` and `vue.config.js` files: expose fixed-port Camille development servers.

### Task 1: Add explicit Camille development transport policy

**Files:**

- Modify: `/workspace/camille/packages/schema-core/src/microapp-schema.ts`
- Modify: `/workspace/camille/packages/module-loader/src/index.ts`

**Interfaces:**

- Produces: `RemoteTransportPolicy` with `allowInsecureLoopback?: boolean` and `integrity?: "required" | "optional"`.
- Consumed by: `RemoteManifestLoaderOptions.transportPolicy` and `ModuleLoaderOptions.transportPolicy`.

- [x] **Step 1: Make manifest structure compatible with explicit runtime development policy**

Change `allowedOrigins` so it structurally accepts HTTPS origins and loopback HTTP origins with explicit ports:

```ts
allowedOrigins: {
  type: "array",
  uniqueItems: true,
  items: {
    type: "string",
    pattern: "^(https://[A-Za-z0-9.-]+(?::\\d+)?|http://(localhost|127\\.0\\.0\\.1):\\d+)$"
  }
}
```

For `entryType: "html"`, keep `federation` required but remove schema-level `integrity` from the required list. This matches module entries, whose integrity metadata is already optional in the JSON schema but mandatory in the default runtime loader.

- [x] **Step 2: Add default-secure transport validation to both remote loaders**

Add:

```ts
export interface RemoteTransportPolicy {
  allowInsecureLoopback?: boolean;
  integrity?: "required" | "optional";
}

function assertTransport(input: string, policy: RemoteTransportPolicy = {}): URL {
  const url = new URL(input);
  if (url.protocol === "https:") return url;
  const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) && Boolean(url.port);
  if (loopback && policy.allowInsecureLoopback === true) return url;
  throw new Error(`Remote transport is not allowed: ${url.origin}`);
}
```

Add `transportPolicy?: RemoteTransportPolicy` to both loader option interfaces. `RemoteManifestLoader.load` calls `assertTransport` before origin checking. `RemoteModuleLoader` calls it for the HTML/module entry, HTML base URL, stylesheet, preload, and federation remote URL.

- [x] **Step 3: Make integrity optional only under explicit policy**

In `RemoteModuleLoader`, compute:

```ts
const integrityRequired = this.options.transportPolicy?.integrity !== "optional";
```

For entry and federation integrity:

- throw the existing error when metadata is absent and `integrityRequired` is true;
- call `verifyIntegrity` when metadata is present;
- skip verification only when metadata is absent and `integrityRequired` is false.

Do not weaken origin allowlisting or capability compatibility checks.

- [x] **Step 4: Build the affected Camille packages**

Run:

```bash
pnpm --filter @camille/schema-core... build
pnpm --filter @camille/module-loader... build
```

Expected: both packages compile. Do not run their test suites.

### Task 2: Add Camille's reusable development catalog helper

**Files:**

- Create: `/workspace/camille/packages/host-config/src/development.ts`
- Modify: `/workspace/camille/packages/host-config/src/index.ts`

**Interfaces:**

- Produces: `createDevelopmentCatalog(options): DevelopmentCatalogResult`.
- `DevelopmentCatalogResult` contains `catalog`, `manifestAllowedOrigins`, and `transportPolicy`.

- [x] **Step 1: Implement the helper without importing runtime values from `index.ts`**

Use `import type { HostCatalog } from "./index.js"`; define `DevelopmentConfigError` locally so `index.ts -> development.ts -> index.ts` has no runtime cycle.

```ts
export interface DevelopmentCatalogEntry {
  id: string;
  origin: string;
  manifestPath?: string;
  enabled?: boolean;
}

export interface DevelopmentCatalogOptions {
  entries: readonly DevelopmentCatalogEntry[];
  allowInsecureLoopback: true;
}

export interface DevelopmentCatalogResult {
  catalog: HostCatalog;
  manifestAllowedOrigins: string[];
  transportPolicy: { allowInsecureLoopback: true; integrity: "optional" };
}
```

`createDevelopmentCatalog` requires `allowInsecureLoopback: true`, rejects duplicate/invalid ids, rejects duplicate origins, and accepts only `http://localhost:<port>` or `http://127.0.0.1:<port>`. It returns manifest URLs constructed directly from each remote origin and `manifestPath ?? "/camille.manifest.json"`; callers must not rewrite them.

- [x] **Step 2: Re-export only the public development API**

At the bottom of `index.ts`, add:

```ts
export {
  createDevelopmentCatalog,
  DevelopmentConfigError,
  type DevelopmentCatalogEntry,
  type DevelopmentCatalogOptions,
  type DevelopmentCatalogResult
} from "./development.js";
```

- [x] **Step 3: Build the complete host-config dependency chain**

Run: `pnpm --filter @camille/host-config... build`

Expected: `packages/host-config/dist/development.js` exists and `dist/index.js` exports `createDevelopmentCatalog`.

### Task 3: Define and generate App development metadata

**Files:**

- Create: `/workspace/camille-app/config/camille-dev-apps.json`
- Create: `/workspace/camille-app/scripts/validate-app-dev-apps.mjs`
- Create: `/workspace/camille-app/scripts/prepare-app-dev-remotes.mjs`
- Modify: `/workspace/camille-app/.gitignore`
- Modify: `/workspace/camille-app/package.json`

**Interfaces:**

- Consumes: `config/camille-apps.json`, each subapp's source `camille.manifest.json`, and `createDevelopmentCatalog`.
- Produces: remote-served `/camille.manifest.json` files and host-served `/camille-dev-catalog.json`.

- [x] **Step 1: Add the exact inventory shape**

```json
{
  "hostOrigin": "http://localhost:8092",
  "catalogPath": "/camille-dev-catalog.json",
  "applications": [{ "id": "app-manager-user", "port": 8101, "manifestPath": "/camille.manifest.json" }]
}
```

- [x] **Step 2: Validate exact correspondence before generating files**

`validate-app-dev-apps.mjs` rejects unknown or missing top-level keys, a non-loopback `hostOrigin`, a catalog path other than an absolute path, unknown/disabled/missing app ids, duplicate ids, duplicate ports, ports outside `1024..65535`, and manifest paths that do not begin with `/`. It prints:

```text
Validated 16 App development applications on ports 8101-8116
```

- [x] **Step 3: Generate remote manifests and the unmodified Camille catalog**

For every app, derive `origin = http://localhost:<port>`, read its source `camille.manifest.json`, and write `<app>/public/camille.manifest.json` with:

- `id`, `entry: origin + "/"`, and `allowedOrigins: [origin]`;
- production catalog values for `federation.remoteName`, `routing.basePath`, `isolation.mode`, and `cachePolicy`;
- the existing `federation.remoteEntry: "./remoteEntry.js"`;
- no `integrity` or `federation.integrity`.

Call `createDevelopmentCatalog` with the exact remote origins and manifest paths, then write its `catalog` unchanged to `apps/app-manager-core/public/camille-dev-catalog.json`.

- [x] **Step 4: Ignore only generated development metadata**

Add:

```gitignore
apps/app-*/public/camille.manifest.json
apps/app-manager-core/public/camille-dev-catalog.json
```

- [x] **Step 5: Add deterministic preparation commands**

```json
"validate:app-dev-apps": "node scripts/validate-app-dev-apps.mjs",
"prepare:app-dev-remotes": "pnpm --filter '@camille/host-config...' build && pnpm validate:app-dev-apps && node scripts/prepare-app-dev-remotes.mjs"
```

Declare `"@camille/host-config": "workspace:*"` in the root `devDependencies`, then run `HUSKY=0 pnpm install --lockfile-only` so the generator has an explicit package dependency and the lockfile matches.

Run: `pnpm prepare:app-dev-remotes`

Expected: host-config is rebuilt from Camille-main, 16 ignored remote manifests and one ignored host catalog are generated, and no `dist` directory is read or copied.

### Task 4: Make the App host consume explicit development configuration

**Files:**

- Modify: `/workspace/camille-app/apps/app-manager-core/src/camille/catalog.js`
- Modify: `/workspace/camille-app/apps/app-manager-core/src/camille/manifest.js`
- Modify: `/workspace/camille-app/apps/app-manager-core/src/camille/kernel.js`

**Interfaces:**

- Consumes: `VUE_APP_CAMILLE_DEVELOPMENT` and `VUE_APP_CAMILLE_CATALOG_URL`.
- Produces: default-secure production loading and explicit loopback/optional-integrity development loading.

- [x] **Step 1: Load manifests from origins declared by the trusted catalog**

After fetching the same-origin catalog, derive:

```js
const manifestAllowedOrigins = [...new Set([origin, ...descriptors.map(({ manifest }) => new URL(manifest, origin).origin)])];
```

Pass that list and the selected `transportPolicy` into `loadManifest`. Production catalogs remain same-origin; development catalogs can point at the 16 loopback servers.

- [x] **Step 2: Pass transport policy through `loadManifest`**

Extend its options to accept `allowedOrigins = [origin]` and `transportPolicy`. Construct `RemoteManifestLoader` with those exact values.

- [x] **Step 3: Select development policy only from an explicit flag**

In `createBrowserCamilleKernel`:

```js
const development = process.env.NODE_ENV !== "production" && process.env.VUE_APP_CAMILLE_DEVELOPMENT === "true";
const transportPolicy = development ? { allowInsecureLoopback: true, integrity: "optional" } : { allowInsecureLoopback: false, integrity: "required" };
const catalogUrl = process.env.VUE_APP_CAMILLE_CATALOG_URL || "/camille-catalog.json";
```

Pass `transportPolicy` to `RemoteModuleLoader` and pass both values into `loadEnabledManifests`. Do not infer development policy from hostname alone.

- [x] **Step 4: Build the host as a static verification**

Run: `pnpm --filter app-manager-core build:dev`

Expected: the host compiles with the new Camille loader options.

### Task 5: Prove one remote's integrated development behavior before scaling

**Files:**

- Modify: `/workspace/camille-app/apps/app-manager-user/package.json`
- Modify: `/workspace/camille-app/apps/app-manager-user/vue.config.js`
- Modify: `/workspace/camille-app/package.json`

**Interfaces:**

- Produces: a working user remote at `http://localhost:8101` loaded by the host at `http://localhost:8092`.

- [x] **Step 1: Add the user Camille server**

Add:

```json
"serve:camille": "CAMILLE_RUNTIME=true RUN_TYPE=server vue-cli-service serve --mode staging"
```

Set its Vue CLI development server to port `Number(process.env.CAMILLE_DEV_PORT) || 8101`, retain `hot: true`, set `liveReload: true`, retain `publicPath: "auto"`, and set `Access-Control-Allow-Origin: "http://localhost:8092"`.

- [x] **Step 2: Add a host-only development command**

```json
"dev:app:host": "pnpm prepare:app-dev-remotes && VUE_APP_CAMILLE_DEVELOPMENT=true VUE_APP_CAMILLE_CATALOG_URL=/camille-dev-catalog.json pnpm --filter app-manager-core serve"
```

Confirm all of the following before editing the other 15 apps:

- the manifest is fetched from `http://localhost:8101/camille.manifest.json`;
- HTML and `remoteEntry.js` are fetched from port 8101 without integrity errors;
- the page mounts under `#subapp-viewport`;
- editing an user Vue component updates the integrated page through Webpack HMR or live reload.

If Webpack cannot patch the federated module in place, document that the supported fallback is recompilation followed by a manual browser refresh. A browser refresh clears both `RemoteModuleLoader` and `CamilleKernel` in-memory caches. Do not claim component-level HMR or automatic live reload unless this checkpoint proves it.

### Task 6: Scale the proven configuration to all 16 remotes

**Files:**

- Modify: remaining 15 App subapp `package.json` files.
- Modify: remaining 15 App subapp `vue.config.js` files.
- Create: `/workspace/camille/packages/dev-tools/bin/camille-dev.mjs`

**Interfaces:**

- Consumes: `CAMILLE_DEV_PORT` assigned by the root runner.
- Produces: all development servers on ports `8101..8116` with the same origin and federation behavior proven in Task 5.

- [x] **Step 1: Apply only development-server settings**

For each app, set `devServer.port` to `Number(process.env.CAMILLE_DEV_PORT) || <assigned-port>`, `hot: true`, `liveReload: true`, `allowedHosts: "all"`, and the host-specific CORS header. Keep every existing Module Federation name, exposed module, externals, loader customization, and production output unchanged.

- [x] **Step 2: Statically inspect every effective config**

`check-app-dev-configs.mjs` reads the validated inventory and, for each app, sets `CAMILLE_DEV_PORT`, resolves its source directory from `camille-apps.json`, clears the CommonJS require cache, requires `vue.config.js`, and asserts:

```js
if (config.publicPath !== "auto") throw new Error(`${app.id}: publicPath must be auto`);
if (config.devServer?.port !== app.port) throw new Error(`${app.id}: unexpected dev port`);
if (config.devServer?.hot !== true) throw new Error(`${app.id}: HMR must be enabled`);
if (config.devServer?.liveReload !== true) throw new Error(`${app.id}: liveReload must be enabled`);
if (config.devServer?.headers?.["Access-Control-Allow-Origin"] !== inventory.hostOrigin) {
  throw new Error(`${app.id}: invalid host CORS origin`);
}
```

Restore the original `CAMILLE_DEV_PORT` after the loop and print `Validated Camille development config for 16 App applications`.

Run: `camille-dev check-configs --project-root .`

Expected: the exact validation message above.

### Task 7: Add reliable all-process orchestration

**Files:**

- Create: `/workspace/camille/packages/dev-tools/src/index.ts`
- Create: `/workspace/camille/packages/dev-tools/bin/camille-dev.mjs`
- Create: `/workspace/camille/packages/dev-tools/bin/camille-dev.mjs`
- Modify: `/workspace/camille-app/package.json`
- Modify: `/workspace/camille-app/README.md`

**Interfaces:**

- Produces: `spawnDevelopmentProcess`, `terminateDevelopmentProcess`, remote-group, host-only, and aggregate commands.

- [x] **Step 1: Implement process-group lifecycle once**

On macOS/Linux, spawn pnpm with `detached: true` and terminate the entire group with `process.kill(-child.pid, signal)`. On Windows, use `child.kill(signal)`. Ignore `ESRCH`, forward `SIGINT` and `SIGTERM`, and terminate siblings when any child exits unexpectedly.

```js
export const spawnDevelopmentProcess = (args, options) =>
  spawn("pnpm", args, {
    ...options,
    stdio: "inherit",
    detached: process.platform !== "win32"
  });

export const terminateDevelopmentProcess = (child, signal = "SIGTERM") => {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (error?.code !== "ESRCH") throw error;
  }
};
```

- [x] **Step 2: Start all remotes from the validated inventory**

`dev-app-remotes.mjs` spawns `pnpm --filter <id> serve:camille` for every inventory record with `CAMILLE_DEV_PORT=<port>`. It uses the shared cleanup functions and never builds production bundles.

- [x] **Step 3: Start host and remote groups together**

`dev-app.mjs` starts `pnpm dev:app:remotes` and `pnpm dev:app:host` with shared cleanup. Add:

```json
"dev:app:remotes": "camille-dev remotes --project-root .",
"dev:app": "camille-dev all --project-root ."
```

- [x] **Step 4: Document supported reload behavior accurately**

Document ports, the three dev commands, direct remote manifest loading, and the production/dev distinction. State component HMR or automatic live reload only if Task 5 proved it; otherwise state that developers refresh the browser after the remote recompiles.

### Task 8: Final verification without automated test suites

**Files:** Verify only.

- [x] **Step 1: Run builds and static checks**

```bash
pnpm --filter @camille/host-config... build
pnpm validate:app-catalog
pnpm validate:app-dev-apps
pnpm prepare:app-dev-remotes
camille-dev check-configs --project-root .
git -C /workspace/camille diff --check
git -C /workspace/camille-app diff --check
```

Expected: builds and validations pass, generated development metadata is ignored, and neither production bundles nor copied runtime source appear in App.

- [x] **Step 2: Verify aggregate startup and cleanup**

Run `pnpm dev:app`, confirm ports `8092` and `8101..8116` listen, then press Ctrl-C and confirm none of those ports remains occupied.

- [x] **Step 3: Leave both repositories uncommitted**

Do not stage or commit any Camille-main or App changes.
