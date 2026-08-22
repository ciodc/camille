# Camille Developer Guide

## Architecture at a glance

Camille separates platform ownership from business UI:

```text
Master application
  menu + breadcrumbs + router + permissions
  capability manager + shared event/state services
  sandbox runtime
        |
        +-- Shadow Root -> React business module
        +-- Shadow Root -> Vue business module
```

The master is the only owner of global layout, navigation, browser history, permission decisions, shared coordination, and failure fallbacks. A trusted internal sub-app receives a dedicated Shadow Root and a capability-scoped `HostBridge`. Shadow DOM isolates UI styles; the capability bridge limits accidental coupling. It is not a security boundary for hostile JavaScript.

## Repository map

| Path                          | Responsibility                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `apps/master`                 | Integrated shell, menu, breadcrumbs, route activation, and sub-app mount slots                                                 |
| `apps/react-demo`             | React schema renderer plus integrated and standalone adapters                                                                  |
| `apps/vue-demo`               | Vue schema renderer plus integrated and standalone adapters                                                                    |
| `apps/examples`               | Declarative MicroApp schemas and manifests                                                                                     |
| `packages/bridge-core`        | Framework-neutral manifest, lifecycle, cleanup, and bridge contracts                                                           |
| `packages/capability-manager` | Per-app bridge creation and capability enforcement                                                                             |
| `packages/event-bus`          | Owner- and topic-scoped publish/subscribe                                                                                      |
| `packages/state-bridge`       | Namespaced shared state and subscriptions                                                                                      |
| `packages/shadow-host`        | Shadow Root creation, theme-variable injection, and DOM cleanup                                                                |
| `packages/sandbox-runtime`    | Mount, activate, deactivate, unmount, revocation, and error wrapping                                                           |
| `packages/schema-core`        | JSON schema and validation for declarative business UI                                                                         |
| `packages/microapp-runtime*`  | React and Vue recursive schema renderers                                                                                       |
| `packages/microapp-router`    | Catalog, route, schema, and menu loading helpers for standalone flows                                                          |
| `packages/component-registry` | Host-owned schema component resolution                                                                                         |
| `packages/data-engine`        | Host-owned symbolic data-source implementations                                                                                |
| `packages/permission-engine`  | RBAC and optional ABAC evaluation                                                                                              |
| `packages/schema-cli`         | Schema validation API and CLI                                                                                                  |
| `packages/module-loader`      | Local adapters plus controlled remote manifest/ESM loading                                                                     |
| `packages/policy-engine`      | Fail-closed authorization and structured audit decisions                                                                       |
| `packages/platform-services`  | HTTP, storage, dialog, notification, i18n, config, and flag adapters                                                           |
| `packages/observability`      | Telemetry, health, load budgets, and circuit breaking                                                                          |
| `packages/dev-tools`          | Framework-neutral generated-port orchestration, mixed live/cached catalogs, independent build artifacts, and cache maintenance |

## Local setup

Requirements: Node.js 20 or newer and Corepack.

```bash
corepack enable
pnpm install
pnpm validate:schemas
pnpm test
pnpm typecheck
pnpm build
```

Run the integrated master:

```bash
pnpm demo
```

Run the same master with a different initial route:

```bash
pnpm demo:react
pnpm demo:vue
```

Run framework-only development adapters when working on a renderer independently:

```bash
pnpm demo:react:standalone
pnpm demo:vue:standalone
```

Standalone adapters are development tools. Do not add global navigation to a sub-app or embed a standalone page in the master.

For a larger host with independently runnable remotes, use `@camille/dev-tools` to start one selected app with HMR while inactive applications load from a local validated cache. The tool exposes framework-neutral Camille environment variables and supports configured `VITE_*` or `VUE_APP_*` aliases instead of requiring a framework configuration file. See [Local Microapp Development with Camille Dev Tools](local-microapp-development.md) for configuration, commands, generated ports, cache invalidation, separate-terminal operation, and troubleshooting.

## Adding an integrated sub-app

### 1. Define the business schema

Add the schema and its declarative manifest under `apps/examples/<app-id>`. Keep executable code, credentials, direct authentication logic, and environment-specific service URLs out of JSON.

Validate the schema:

```bash
pnpm validate:schemas
```

### 2. Implement a framework adapter

Export a `MicroAppModule`. React and Vue helpers are available in:

- `apps/react-demo/src/subapp.tsx`
- `apps/vue-demo/src/subapp.ts`

The adapter mounts only into `context.target` and registers all listeners, observers, timers, and framework disposers through `context.cleanup.add(...)`.

```ts
import type { MicroAppModule } from "@camille/bridge-core";

export const module: MicroAppModule = {
  async mount(context) {
    // Render business UI into context.target.
    const unsubscribe = context.bridge.events?.subscribe("users.updated", () => undefined);
    if (unsubscribe) context.cleanup.add(unsubscribe);
  },
  async unmount() {
    // Framework-level teardown; infrastructure cleanup is automatic.
  }
};
```

Never mount into `document.body`, query another sub-app's DOM, render the master menu, mutate `history`, or import the master's store.

Existing Vue, React, or Angular SAP applications can preserve their standalone bootstrap and add a thin framework lifecycle adapter instead of being rewritten into the schema renderer. See [Integrating Existing SAP Frontend Applications](integrating-existing-sap-apps.md) for framework bootstraps, embedded routing, Shadow DOM overlays, SAP API and authentication boundaries, Module Federation publishing, manifests, and migration tests.

### 3. Declare only required capabilities

The canonical `integrated-manifest.json` contract is defined by `schema-core` and re-exported by `bridge-core`. Use the smallest versioned grant set and declare allowed event topics and state namespaces separately.

```json
{
  "manifestVersion": "1.0.0",
  "id": "users",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "entry": "@company/users/integrated",
  "framework": "react",
  "routes": [{ "path": "/users", "title": "Users", "permission": "user.read" }],
  "capabilities": [
    { "name": "navigation", "version": "1.0" },
    { "name": "events.publish", "version": "1.0" }
  ],
  "events": { "publish": [{ "topic": "users.updated", "version": "1.0", "payloadSchema": { "type": "object", "required": ["userId"] } }] },
  "permissions": ["user.read"],
  "cachePolicy": "retain"
}
```

Capability names alone do not grant arbitrary access:

- navigation requests are delegated to the master route and permission policy;
- publishing and subscribing are limited to declared topics;
- state reads and writes are limited to declared namespaces;
- every bridge operation fails after the sandbox is revoked.

### 4. Register it in the master

The current v1 master uses static local registration in `apps/master/src/main.tsx`. Register the manifest, integrated module, host element, and master-owned menu metadata with `MasterKernel.register(...)`.

Menu labels, grouping, usering, icons, breadcrumbs, and visibility belong to the master. A sub-app route declaration supplies routable business metadata but never arbitrary menu UI.

Use `RemoteManifestLoader` and `RemoteModuleLoader` for remote delivery. Never use `eval`, injected scripts, unvalidated dynamic imports, or origins absent from the manifest/host allowlists.

## Cross-app communication

### Events

Use `bridge.events`, never `window.dispatchEvent`:

```ts
bridge.events?.publish("users.updated", { userId: "ORD-1001" });
```

Topics must appear in the manifest allowlist. Publisher and subscriber schemas must match in `pnpm validate:contracts`, and payloads are validated again at publish time.

## Browser security and supply chain

The master serves a restrictive CSP from Vite development and preview headers. Production infrastructure must deliver the same policy as an HTTP header and enumerate required API, telemetry, and approved module origins in `connect-src`. Verified ESM is fetched and integrity-checked by Camille's pinned `es-module-shims` runtime, then executed from generated `blob:` module URLs, so `script-src` must include `blob:` as well as `'self'`; remote origins do not belong in `script-src`. Shadow-root UI libraries currently require inline styles.

CI runs production dependency auditing, contract/boundary validation, deterministic gzip bundle budgets, browser tests, and CycloneDX SBOM generation. New dependency licenses must be reviewed against the organization allowlist before merge; generated SBOM artifacts are the evidence input for that review.

### Shared state

Use `bridge.state` for intentionally shared, small coordination state:

```ts
bridge.state?.write("users", "selectedId", "ORD-1001");
const selected = bridge.state?.read<string>("users", "selectedId");
```

Keep business caches and framework-local state inside the sub-app. Shared state namespaces are not a replacement for Redux, Pinia, Zustand, or a server-state cache.

### Navigation

Use `bridge.navigation.go(path)`. The capability manager checks that the destination is declared by the calling app and that the host permission policy allows it before delegating to the master kernel.

## Lifecycle and cleanup

The implemented runtime states are `mounted`, `active`, `inactive`, and `destroyed`.

```text
mount -> activate -> deactivate -> activate
                       |
                       +-> unmount -> destroyed
```

Unmount revokes event and state scopes, runs registered cleanup callbacks, destroys Shadow DOM content, and makes later bridge calls fail. Mount, activation, deactivation, and unmount failures are wrapped in `SandboxRuntimeError` with the app id and lifecycle phase.

## Testing expectations

Every package uses Vitest. Add focused tests beside the affected source, then run the package and root gates:

```bash
pnpm --filter @camille/<package> test
pnpm --filter @camille/<package> typecheck
pnpm test
pnpm typecheck
pnpm build
pnpm validate:schemas
```

For platform changes, cover at least:

- allowed and rejected capability calls;
- route permission checks before activation;
- isolated Shadow Roots;
- cleanup and revocation after unmount;
- cross-framework event/state exchange;
- fallback behavior when one sub-app fails.

Run `pnpm test:e2e` for the production-preview browser path. It verifies navigation/history, Shadow roots, and React/Vue coordination; add scenarios when changing runtime ownership or lifecycle behavior.

## GitLab CI

GitLab runs schema/contract validation, type checking, unit and browser tests, builds, bundle budgets, dependency/license checks, SBOM generation, publication, review apps, promotion, and rollback. See `docs/gitlab-operations.md` for protected variables and dry runs.

Do not add credentials to the repository. Configure protected variables, environment approvers, and provenance policy before enabling mutation jobs in a real GitLab project.
