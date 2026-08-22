# Platform Kernel Capability Sandbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a production-oriented platform kernel in which the master owns navigation and coordination while trusted React/Vue sub-app modules mount business UI into isolated Shadow Roots through scoped capabilities.

**Architecture:** Framework-neutral contracts define manifests, lifecycle, and the host bridge. Small event, state, capability, Shadow DOM, and sandbox packages compose into a master-owned runtime; sub-apps receive only declared grants and a Shadow Root target, and teardown revokes access and subscriptions.

**Tech Stack:** TypeScript, Vitest, DOM-compatible ShadowRoot APIs, existing React/Vue packages, pnpm workspaces, GitLab CI.

## Global Constraints

- The master exclusively owns layout, menu, breadcrumbs, router/history, auth/permissions, and shared coordination.
- Sub-apps own route business UI and local framework state only.
- Trusted sub-app UI mounts into a dedicated Shadow Root; Shadow DOM is not treated as a malicious-code security boundary.
- V1 capabilities are navigation, topic-scoped events, namespaced state, theme read, telemetry emit, and logger.
- Undeclared capabilities, topics, namespaces, and navigation destinations fail closed.
- Unmount revokes the bridge, subscriptions, cleanup registrations, and DOM content.
- Existing schema packages, component registries, examples, remote manifests, GitLab CI, and user changes remain intact.

---

### Task 1: Bridge contracts and scoped coordination primitives

**Files:**

- Create: `packages/bridge-core/package.json`
- Create: `packages/bridge-core/src/index.ts`
- Create: `packages/event-bus/src/index.ts`
- Create: `packages/event-bus/src/index.test.ts`
- Create: `packages/state-bridge/src/index.ts`
- Create: `packages/state-bridge/src/index.test.ts`

**Interfaces:** Produces `MicroAppManifest`, `MicroAppModule`, `MicroAppMountContext`, `HostBridge`, `TopicEventBus`, and `NamespacedStateStore` for capability composition.

- [x] Write event tests proving allowed delivery, rejected topics, and subscription cleanup.
- [ ] Run `pnpm --filter @camille/event-bus test` and observe missing implementation failure.
- [x] Implement typed topic-scoped publish/subscribe with owner cleanup.
- [x] Write state tests proving namespace isolation, observers, and revoked access.
- [ ] Run `pnpm --filter @camille/state-bridge test` and observe missing implementation failure.
- [x] Implement namespaced reads, writes, subscriptions, and revocation.
- [x] Run both focused test suites and typechecks; expect zero failures.

### Task 2: Capability manager

**Files:**

- Create: `packages/capability-manager/src/index.ts`
- Create: `packages/capability-manager/src/index.test.ts`

**Interfaces:** Consumes bridge contracts, event bus, state store, master navigation policy, theme, telemetry, and logger. Produces `CapabilityManager.createScope(manifest)` returning `{ bridge, revoke }`.

- [x] Write tests for granted navigation/events/state/theme/telemetry/logger and rejection after revocation.
- [ ] Run the focused suite and observe missing implementation failure.
- [x] Implement allowlisted capability assembly, route checks, topic checks, namespace checks, call attribution, and revocation.
- [x] Run focused tests and typecheck; expect zero failures.

### Task 3: Shadow host and sandbox lifecycle

**Files:**

- Create: `packages/shadow-host/src/index.ts`
- Create: `packages/shadow-host/src/index.test.ts`
- Create: `packages/sandbox-runtime/src/index.ts`
- Create: `packages/sandbox-runtime/src/index.test.ts`

**Interfaces:** `createShadowHost(element, theme)` returns a dedicated root, mount target, and destroy function. `SandboxRuntime.mount(manifest, module, hostElement)` orchestrates lifecycle and returns an isolated instance with `activate`, `deactivate`, and `unmount`.

- [x] Write DOM-independent Shadow host tests using a minimal attachShadow fixture and verify distinct roots and cleanup.
- [x] Write sandbox tests proving mount context, state transitions, failure containment, automatic cleanup, bridge revocation, and DOM destruction.
- [ ] Run both focused suites and observe missing implementation failures.
- [x] Implement Shadow host creation and deterministic lifecycle state transitions.
- [x] Run focused tests and typechecks; expect zero failures.

### Task 4: Master ownership and framework example modules

**Files:**

- Create: `apps/master/package.json`
- Create: `apps/master/src/kernel.ts`
- Create: `apps/master/src/kernel.test.ts`
- Create: `apps/react-demo/src/subapp.tsx`
- Create: `apps/vue-demo/src/subapp.ts`
- Modify: `apps/react-demo/src/main.tsx`
- Modify: `apps/vue-demo/src/main.ts`
- Modify: `README.md`

**Interfaces:** `MasterKernel` owns validated routes, permission checks, history adapter, menu/breadcrumb models, capability services, Shadow mounting, activation, and fallback state. React/Vue exports implement `MicroAppModule` and receive no master router or shared store.

- [x] Write master tests proving permission checks before activation, master-owned route transitions, separate Shadow roots, and one-app failure containment.
- [ ] Run the focused suite and observe missing implementation failure.
- [x] Implement the master integration on public kernel package APIs.
- [x] Extract React/Vue business renderers as modules mounting only into the provided Shadow target; keep standalone bootstraps as development adapters.
- [x] Run focused tests, root `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm validate:schemas`; expect zero failures.
