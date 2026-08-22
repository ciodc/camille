# Camille Schema MicroApp Platform

Camille is a pnpm/TypeScript monorepo for declarative and framework-based MicroApps. JSON schemas and remote manifests are treated as untrusted input and validated before the runtime resolves components, modules, resources, capabilities, or rollout decisions.

## Packages

- `schema-core`: versioned schema and integrated-manifest contracts with strict JSON Schema validation.
- `component-registry`: framework-neutral component contracts and resolution.
- `microapp-runtime`: permission-aware recursive React renderer and lifecycle events.
- `microapp-runtime-vue`: equivalent permission-aware Vue renderer for the same schema contract.
- `microapp-router`: centralized shell-route resolution and validated remote JSON loading.
- `data-engine`: host-owned symbolic data-source implementations.
- `permission-engine`: RBAC permissions with optional host-owned ABAC policies.
- `schema-cli`: file validation API and command-line entry point.
- `module-loader`: local adapters, graph-verified code-split ESM, HTML-entry Module Federation, iframe isolation, prefetch, dependency governance, runtime plugins, catalogs, rollout, SSR, offline policy, and runtime inspection.
- `policy-engine` and `platform-services`: audited authorization and host APIs.
- `observability`: telemetry, health, budgets, and circuit breaking.
- `dev-tools`: generated-port local orchestration, all-live development, selected-app HMR with inactive-app caching, development catalog validation, and production integrity-graph generation.

## Commands

```bash
pnpm install
pnpm build          # tsc --build across every package, then the apps
pnpm dev            # incremental watch: edit a package, dependents see it immediately
pnpm test           # builds first, then runs every package suite without bailing
pnpm verify         # everything a merge request must pass, in about ten seconds
```

`pnpm verify` is the one to remember. It runs lint, formatting, typecheck, tests, contract and
boundary checks, test-name and generated-validator checks, schema validation with symbol linking,
and a headless render of every route.

`pnpm verify:full` adds the slower gates: app builds, bundle budgets, coverage thresholds, license
policy and the Playwright suite.

<details>
<summary>Every script</summary>

| Command                                | What it does                                                                                   |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `pnpm build`                           | Build all packages (project references) and then the apps.                                     |
| `pnpm build:apps`                      | Build the demo applications.                                                                   |
| `pnpm build:framework-demo`            | See `package.json`.                                                                            |
| `pnpm build:framework-demo:remotes`    | See `package.json`.                                                                            |
| `pnpm build:packages`                  | Build packages only, incrementally.                                                            |
| `pnpm changeset`                       | Record a changeset for a published package.                                                    |
| `pnpm check:bundles`                   | Per-app gzip budgets for totals and the largest chunk.                                         |
| `pnpm check:framework-demo:production` | See `package.json`.                                                                            |
| `pnpm check:framework-demo:remote`     | See `package.json`.                                                                            |
| `pnpm check:licenses`                  | Production dependency license allowlist.                                                       |
| `pnpm check:platform-globals`          | Fail if sub-app code reaches browser globals instead of capabilities.                          |
| `pnpm check:test-names`                | Fail if a test file does not name the source it covers.                                        |
| `pnpm check:validators`                | Fail if the committed standalone validators drift from the schema source.                      |
| `pnpm coverage`                        | Run every suite in one process and enforce coverage thresholds.                                |
| `pnpm demo`                            | Master shell on 4172.                                                                          |
| `pnpm demo:framework`                  | Framework integration host on 4175.                                                            |
| `pnpm demo:master`                     | Master shell on 4172.                                                                          |
| `pnpm demo:react`                      | Master shell showing React first, on 4173.                                                     |
| `pnpm demo:react:standalone`           | React schema host on 4178.                                                                     |
| `pnpm demo:vue`                        | Master shell showing Vue first, on 4174.                                                       |
| `pnpm demo:vue:standalone`             | Vue schema host on 4179.                                                                       |
| `pnpm dev`                             | Watch and rebuild packages incrementally.                                                      |
| `pnpm dev:framework`                   | Framework host plus both standalone sub-apps.                                                  |
| `pnpm dev:framework:host`              | See `package.json`.                                                                            |
| `pnpm dev:framework:react`             | See `package.json`.                                                                            |
| `pnpm dev:framework:remote`            | See `package.json`.                                                                            |
| `pnpm dev:framework:remote:all`        | See `package.json`.                                                                            |
| `pnpm dev:framework:vue`               | See `package.json`.                                                                            |
| `pnpm format`                          | Prettier over structured data and prose.                                                       |
| `pnpm format:check`                    | Fail if data or prose formatting drifts.                                                       |
| `pnpm generate:framework-demo:catalog` | See `package.json`.                                                                            |
| `pnpm generate:sbom`                   | CycloneDX SBOM.                                                                                |
| `pnpm lint`                            | oxlint across the workspace.                                                                   |
| `pnpm lint:fix`                        | oxlint with autofix.                                                                           |
| `pnpm render:schemas`                  | Render every route headlessly against a stub registry.                                         |
| `pnpm test`                            | Build packages, then run every package suite.                                                  |
| `pnpm test:e2e`                        | Playwright suite against a production preview of the master shell.                             |
| `pnpm test:e2e:verified-esm`           | Real-browser graph integrity, CSP, and shim retry coverage.                                    |
| `pnpm test:framework-demo`             | See `package.json`.                                                                            |
| `pnpm test:only`                       | Run suites without building first.                                                             |
| `pnpm typecheck`                       | Type-check packages and apps.                                                                  |
| `pnpm typecheck:framework-demo`        | See `package.json`.                                                                            |
| `pnpm validate:contracts`              | Check cross-package contract compatibility.                                                    |
| `pnpm validate:schemas`                | Validate example schemas, enforce bounds and node ids, link symbols against the host registry. |
| `pnpm verify`                          | Everything a merge request must pass.                                                          |
| `pnpm verify:full`                     | verify plus the slower gates.                                                                  |
| `pnpm version-packages`                | Apply changesets to package versions.                                                          |

</details>

Business schemas live under `apps/examples`. They reference symbolic component, data-source, permission, and action names; the host application owns their implementations.

## Runnable UI demos

The schema-rendering hosts render `apps/examples/user-center/schema.json` with different UI systems:

```bash
# Shared master shell, initially showing React (port 4173)
pnpm demo:react

# The same master shell, initially showing Vue (port 4174)
pnpm demo:vue

# Master shell on its default port
pnpm demo
```

The framework integration demo loads validated remote manifests and mounts React and Vue `MicroAppModule` adapters through the governed runtime:

```bash
# Framework host only, port 4175
pnpm demo:framework

# Host plus standalone React and Vue development servers
pnpm dev:framework
```

The framework demo exposes its development manifests at:

```text
http://127.0.0.1:4175/manifests/users.json
http://127.0.0.1:4175/manifests/operations.json
```

Both schema hosts render the identical master-owned layout, menu, breadcrumbs, router, permission boundary, capability scopes, lifecycle, inspector, and operational policies. Framework-only development adapters remain available as `pnpm demo:react:standalone` and `pnpm demo:vue:standalone`.

The React schema host maps schema components to `PageContainer`, `ProCard`, `ProTable`, and Ant Design buttons. The Vue schema host maps the same component types to Element Plus container, card, table, tag, and button components.

Both schema demos read the centralized catalog at `apps/microapps.json`. Visiting `/microapps/user-center/users` resolves the `user-center` registration, fetches `/user-center/schema.json` over HTTP, validates it, and renders its internal `/users` route. Production deployments can replace `schemaUrl` with an absolute CDN URL without changing either host runtime.

## Platform kernel integration

Integrated sub-apps export `MicroAppModule` adapters. The master kernel owns layout, menu metadata, breadcrumbs, browser history, permission checks, catalogs, rollout, shared coordination, isolation, lifecycle, budgets, health, and failure fallbacks. A mounted sub-app receives an instance identity, a dedicated host target, and only the declared `HostBridge` capabilities; it does not receive the master router or shared store.

The master uses `IntegratedModuleLoader` to dispatch local package adapters and remote manifests through one path. A remote may publish ESM; Camille generates and validates the complete module-integrity graph, installs it in an enforced shim-mode runtime, and imports the original HTTPS entry so relative chunks retain a working base URL. The same graph protection applies to ESM Module Federation containers discovered through HTML entries. See [Verified Code-Split ESM Modules](docs/verified-esm-modules.md) and [HTML Entry + Module Federation Runtime](docs/html-entry-module-federation.md).

A subapp may register a complete application, a routed subtree, or one asynchronously bundled route page. The host owns global browser history while the embedded application uses a memory router and loads its own route chunks. See [Route-Page MicroApp Architecture](docs/microapp-route-page-architecture.md).

Camille supports three isolation modes:

- `shadow-dom` for trusted modern applications;
- `light-dom` for trusted applications with incompatible overlay or styling libraries;
- `iframe` for legacy or lower-trust applications using an origin-checked lifecycle and bridge protocol.

The runtime also implements network-aware prefetch, embedded route synchronization, dependency sharing policy, multi-instance scopes, suspend/resume and snapshot/restore cache policies, runtime plugins, development DevTools, signed catalog resolution, deterministic canaries, last-known-good fallback, health rollback, governed nesting, runtime budgets, compatibility checks, SSR fragment contracts, and versioned service-worker cache policy. See [Platform Runtime Governance](docs/platform-runtime-governance.md).

Existing enterprise applications do not need to be rewritten as declarative schema applications. Vue, React, and Angular applications that integrate with SAP can preserve standalone execution, add a thin `MicroAppModule` lifecycle adapter, and publish that adapter through the same HTML-entry Module Federation path. See [Integrating Existing SAP Frontend Applications](docs/integrating-existing-sap-apps.md).

The standalone demo entrypoints remain development adapters. They are not the integrated ownership model and must not be embedded as sub-app modules.

## Trust boundaries

Schemas cannot contain executable code or direct network credentials. The host must register approved components, data sources, permissions, actions, origins, and rollout/catalog policies, and must validate each downloaded artifact before use.

HTML entries are treated as metadata rather than executable documents. The loader ignores body markup and unmarked scripts, requires origin allowlists and integrity metadata, and loads only the explicitly declared Module Federation remote.

Direct ESM manifests declare entry integrity plus a generated digest for every reachable module. Required-integrity loading rejects incomplete graphs and imports from the original immutable URL only through Camille's integrity-enforcing ESM runtime.

Shadow DOM and capability scoping are governance and accidental-coupling boundaries, not hostile-JavaScript isolation. Lower-trust code must use iframe mode or an external process boundary.

## Developer documentation

- [Migrating a Microfrontend Platform to Camille](docs/migrations/microfrontend-to-camille.md): framework-neutral inventory, registration, adapter, publishing, and cutover guidance.
- [Migrating from qiankun to Camille](docs/migrations/qiankun-to-camille.md): registration, lifecycle, router, state, asset, and clean-cutover mapping.
- [Microfrontend Runtime Mapping](docs/migrations/framework-runtime-mapping.md): React, Vue, Angular, single-spa, Module Federation, iframe, route-page, and schema patterns.
- [Multi-App Host Migration Case Study](docs/migrations/case-study-multi-app-host.md): anonymized staged migration, ownership model, gaps, and validation outcomes.
- [Developer guide](docs/developer-guide.md): repository boundaries, local workflows, adding a sub-app, bridge usage, testing, and CI expectations.
- [Local Microapp Development](docs/local-microapp-development.md): generated ports, selected-app startup, inactive-app caching, separate host/remotes terminals, independent production targets, page-config CI artifacts, and troubleshooting.
- [Using Camille as a MicroApp Framework](docs/getting-started-as-a-microapp-framework.md): runnable host, remote manifests, local adapters, route synchronization, and publishing examples.
- [Route-Page MicroApp Architecture](docs/microapp-route-page-architecture.md): complete-app, routed-subtree, and single async-route-page registration architecture.
- [Platform Runtime Governance](docs/platform-runtime-governance.md): isolation, routing, prefetch, dependency sharing, multi-instance lifecycle, plugins, DevTools, catalogs, rollout, nesting, budgets, compatibility, SSR, and offline caching.
- [HTML Entry + Module Federation Runtime](docs/html-entry-module-federation.md): remote publishing contract, manifest fields, security checks, and host integration.
- [Verified Code-Split ESM Modules](docs/verified-esm-modules.md): ESM publishing, generated graph integrity, loader enforcement, and development policy.
- [Integrating Existing SAP Frontend Applications](docs/integrating-existing-sap-apps.md): production migration patterns for existing SAP-facing Vue, React, and Angular applications.
- [Implementation status and roadmap](docs/implementation-status.md): repository-local completion and external activation requirements.
- [Platform-kernel design](docs/superpowers/specs/2026-07-11-platform-kernel-capability-sandbox-design.md): ownership and isolation decisions.

Repository-local production-readiness controls are implemented. Deployment activation still requires protected GitLab variables and infrastructure described in [GitLab operations](docs/gitlab-operations.md).
