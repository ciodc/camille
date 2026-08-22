# Camille End-to-End Demo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a runnable onboarding demo showing Camille as a complete microapp framework with a React host, React and Vue subapps, HostBridge coordination, lifecycle management, isolation, inspection, and direct local-development scripts.

**Architecture:** Add a dedicated `apps/framework-demo` host and two package-based subapps. The host assembles Camille explicitly from manifests, `LocalModuleLoader`, `IntegratedModuleLoader`, `CapabilityManager`, `SandboxRuntime`, the event bus, state store, route bridge, and runtime inspector. Both subapps export production-compatible `MicroAppModule` adapters and use the same integrated-manifest contract required for remote HTML-entry deployment.

**Tech Stack:** TypeScript 5.7+, React 19, Vue 3.5, Vite 5, pnpm workspaces, Vitest, Playwright, Camille packages.

## Global Constraints

- Keep the demo separate from `apps/master`.
- Use valid `IntegratedMicroAppManifest` contracts.
- Mount only into `MicroAppMountContext.target`.
- Use only manifest-granted `HostBridge` capabilities.
- Use Shadow DOM for both runnable subapps.
- Keep browser history host-owned.
- Add aggregate and direct local-development scripts.
- Do not require a CDN, SAP system, credentials, or external service.

---

### Task 1: Add framework-demo workspace packages

**Files:**

- Create: `apps/framework-demo/package.json`
- Create: `apps/framework-demo/tsconfig.json`
- Create: `apps/framework-demo/vite.config.ts`
- Create: `apps/framework-demo/index.html`
- Create: `apps/framework-demo-react-subapp/package.json`
- Create: `apps/framework-demo-react-subapp/tsconfig.json`
- Create: `apps/framework-demo-vue-subapp/package.json`
- Create: `apps/framework-demo-vue-subapp/tsconfig.json`

**Interfaces:**

- Produces package exports `@camille/framework-demo-react-subapp/integrated` and `@camille/framework-demo-vue-subapp/integrated`.
- Produces direct commands `dev:framework-host`, `dev:framework-react`, and `dev:framework-vue`.

- [ ] Add package metadata, Vite configuration, and TypeScript project files.
- [ ] Ensure the host runs on port `4175`, React standalone on `4176`, and Vue standalone on `4177`.
- [ ] Confirm packages remain inside the existing `apps/*` workspace glob.

### Task 2: Implement React Users MicroApp

**Files:**

- Create: `apps/framework-demo-react-subapp/src/app.tsx`
- Create: `apps/framework-demo-react-subapp/src/microapp.tsx`
- Create: `apps/framework-demo-react-subapp/src/main.tsx`
- Create: `apps/framework-demo-react-subapp/src/styles.css`
- Create: `apps/framework-demo-react-subapp/integrated-manifest.json`

**Interfaces:**

- Produces `usersMicroApp: MicroAppModule`.
- Publishes `demo.user.selected` with `{ userId: string }`.
- Reads/writes state namespace `demo`.

- [ ] Implement user selection, shared-state write, event publication, telemetry, route display, and navigation to `/demo/operations`.
- [ ] Implement lifecycle cleanup and standalone mounting.
- [ ] Export the lifecycle adapter from the package subpath.

### Task 3: Implement Vue Operations MicroApp

**Files:**

- Create: `apps/framework-demo-vue-subapp/src/App.vue`
- Create: `apps/framework-demo-vue-subapp/src/microapp.ts`
- Create: `apps/framework-demo-vue-subapp/src/main.ts`
- Create: `apps/framework-demo-vue-subapp/src/style.css`
- Create: `apps/framework-demo-vue-subapp/integrated-manifest.json`
- Create: `apps/framework-demo-vue-subapp/vite.config.ts`

**Interfaces:**

- Produces `operationsMicroApp: MicroAppModule`.
- Subscribes to `demo.user.selected`.
- Reads state namespace `demo`.

- [ ] Implement selected-user display, event subscription, host notification, telemetry, route display, and navigation to `/demo/users`.
- [ ] Implement lifecycle cleanup and standalone mounting.
- [ ] Export the lifecycle adapter from the package subpath.

### Task 4: Implement the Camille demo host runtime

**Files:**

- Create: `apps/framework-demo/src/manifests.ts`
- Create: `apps/framework-demo/src/demo-router.ts`
- Create: `apps/framework-demo/src/demo-runtime.ts`
- Create: `apps/framework-demo/src/demo-host.ts`
- Create: `apps/framework-demo/src/inspector-panel.tsx`

**Interfaces:**

- Produces `createDemoRuntime()` returning loaders, capability manager, sandbox runtime, inspector, telemetry records, and notification state.
- Produces `DemoHost` for manifest registration and navigation.

- [ ] Validate and convert integrated manifests.
- [ ] Register local React and Vue lifecycle modules through `IntegratedModuleLoader`.
- [ ] Implement host-owned route resolution and lifecycle transitions.
- [ ] Implement embedded route capability, event validation, shared state, notification display, and inspector updates.
- [ ] Preserve failure isolation with host-owned fallback state.

### Task 5: Implement the visible host application

**Files:**

- Create: `apps/framework-demo/src/app.tsx`
- Create: `apps/framework-demo/src/main.tsx`
- Create: `apps/framework-demo/src/styles.css`

**Interfaces:**

- Consumes `DemoHost` and `RuntimeInspector` snapshots.
- Renders navigation, active subapp slot, notification area, fallback area, and inspector panel.

- [ ] Start at `/demo/users` when the URL is unknown.
- [ ] Navigate between Users and Operations without reloading the page.
- [ ] Refresh inspector and telemetry state after lifecycle changes.
- [ ] Dispose all mounted applications during host teardown.

### Task 6: Add tests

**Files:**

- Create: `apps/framework-demo/src/demo-router.test.ts`
- Create: `apps/framework-demo/src/manifests.test.ts`
- Create: `apps/framework-demo/src/demo-host.test.ts`
- Modify: `playwright.config.ts`
- Create: `e2e/framework-demo.spec.ts`

**Interfaces:**

- Verifies manifest conversion, route resolution, lifecycle transitions, failure isolation, and selected-user cross-app flow.

- [ ] Add focused Vitest tests for pure host behavior.
- [ ] Add a Playwright scenario covering user selection, navigation to Vue, shared user visibility, return navigation, and inspector lifecycle state.

### Task 7: Add local-development scripts

**Files:**

- Modify: `package.json`
- Modify: `apps/framework-demo/package.json`
- Modify: `apps/framework-demo-react-subapp/package.json`
- Modify: `apps/framework-demo-vue-subapp/package.json`

**Interfaces:**

- Produces these commands:
  - `pnpm demo:framework`
  - `pnpm dev:framework`
  - `pnpm dev:framework-host`
  - `pnpm dev:framework-react`
  - `pnpm dev:framework-vue`
  - `pnpm build:framework-demo`
  - `pnpm test:framework-demo`

- [ ] Add a single-process host command for the integrated package-loading demo.
- [ ] Add direct commands for independently developing each package.
- [ ] Add an aggregate command using `pnpm --parallel` so all three development servers can run together.

### Task 8: Add the getting-started guide

**Files:**

- Create: `docs/getting-started-as-a-microapp-framework.md`
- Create: `apps/framework-demo/README.md`
- Modify: `README.md`
- Modify: `docs/developer-guide.md`
- Modify: `docs/html-entry-module-federation.md`

**Interfaces:**

- Documents runnable source code and all local-development commands.

- [ ] Explain Camille ownership boundaries and runtime assembly.
- [ ] Walk through creating a host, lifecycle adapter, manifest, capability grants, routing, isolation, inspection, testing, and remote publishing.
- [ ] Include direct local-development commands and port assignments.
- [ ] Link the guide from all primary documentation entry points.

### Task 9: Verification

- [ ] Run `pnpm install --frozen-lockfile`.
- [ ] Run `pnpm --filter @camille/framework-demo... typecheck`.
- [ ] Run `pnpm test:framework-demo`.
- [ ] Run `pnpm build:framework-demo`.
- [ ] Run `pnpm demo:framework` and execute the Playwright scenario.
- [ ] Confirm existing master, React, and Vue demo commands still resolve.
