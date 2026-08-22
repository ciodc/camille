# Camille v2 Runtime Production Gap Closure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the placeholder v2 controller with real loader/lifecycle composition, deterministic routing and cleanup, green repository gates, and regression coverage for every reviewed finding.

**Architecture:** Keep `ApplicationController` framework-neutral and dependency-injected at its external boundaries. Remote manifest/module acquisition uses the existing module-loader contracts, while lifecycle execution is represented by a small adapter so production hosts can use `SandboxRuntime` and tests can use deterministic in-memory instances. Controller mutations are serialized, router-originated changes bypass history commits, and destruction owns all subscriptions and instances.

**Tech Stack:** TypeScript 5.9, Vitest 2, pnpm workspaces, existing Camille module-loader, permission engine, and sandbox runtime contracts.

## Global Constraints

- Preserve the master-owned router and authorization boundary.
- Never report an application active unless a real module was loaded and mounted.
- Reject unconfigured remote loading instead of substituting no-op modules.
- Run every lifecycle cleanup phase even when an earlier phase fails.
- Keep the existing public `createCamille`, `registerApp`, `registerPage`, `mount`, `leave`, and `updatePermissions` workflows source-compatible where safe.

---

### Task 1: Restore root verification gates

**Files:**

- Modify: `packages/capability-manager/src/index.test.ts`
- Modify: `packages/module-loader/src/platform-runtime.ts`

**Interfaces:**

- Consumes: existing telemetry payload and `PrefetchPolicy.network.minimumEffectiveType`.
- Produces: expectations aligned with instance-attributed telemetry and a type-safe network-rank comparison.

- [x] Add the emitted `instanceId` to the capability telemetry expectation and run the focused test to reproduce the stale assertion.
- [x] Add an explicit fallback for the configured minimum network rank and run module-loader typecheck to reproduce then close TS2532.
- [x] Run both focused packages.

### Task 2: Specify controller production behavior with failing tests

**Files:**

- Modify: `packages/runtime/src/index.test.ts`

**Interfaces:**

- Consumes: `ManifestLoader`, `ApplicationModuleLoader`, `RuntimeLifecycleAdapter`, and `RuntimeDiagnostic` test doubles.
- Produces: regression coverage for remote registration, router echo suppression, serialized remount, exhaustive cleanup, destruction, cancellation, and permission revocation.

- [x] Add one focused test per reviewed behavior.
- [x] Run `pnpm --filter @camille/runtime test` and confirm the new tests fail for missing behavior.

### Task 3: Implement real controller loading and lifecycle orchestration

**Files:**

- Modify: `packages/runtime/src/index.ts`
- Modify: `packages/runtime/package.json`

**Interfaces:**

- Produces: `ManifestLoader.load(url, signal)`, `ApplicationModuleLoader.load(manifest, signal)`, `RuntimeLifecycleAdapter.mount(...)`, `ApplicationController.destroy()`, and stable diagnostic errors.
- Consumes: validated inline/remote manifests, real modules, supplied host targets, and router/permission subscriptions.

- [x] Replace placeholder registrations with fail-closed loader-backed registrations.
- [x] Serialize state-mutating controller operations and distinguish external route synchronization from host navigation commits.
- [x] Clean existing route instances before replacement and remove registry entries only after exhaustive cleanup.
- [x] Store and invoke subscription disposers; make `destroy()` idempotent and reject later mutation.
- [x] Run runtime tests and typecheck until green.

### Task 4: Add production adapters and real-host integration

**Files:**

- Create: `packages/runtime/src/adapters.ts`
- Modify: `packages/runtime/src/index.ts`
- Modify: `packages/runtime/package.json`
- Modify: `apps/master/src/main.tsx`
- Modify: `apps/master/package.json`

**Interfaces:**

- Produces: adapters for `RemoteManifestLoader`, `IntegratedModuleLoader`, and `SandboxRuntime` plus integrated-manifest to runtime-manifest conversion.
- Consumes: existing loader, capability, sandbox, route, event, state, and observability services already assembled by the master.

- [x] Add adapter tests first and verify they fail before implementation.
- [x] Implement adapters without duplicating loader, integrity, or sandbox policy.
- [x] Register and mount the existing React/Vue manifests through `createCamille` in the master lifecycle while preserving shell-owned layout/menu/history.
- [x] Run focused master tests/typecheck/build.

### Task 5: Complete verification and review

**Files:**

- Modify only if a verification command exposes a regression in the changed scope.

**Interfaces:**

- Consumes: root package scripts and approved v2 acceptance matrix.
- Produces: current evidence for tests, typecheck, build, schema/contract/boundary checks, and browser coverage where locally runnable.

- [x] Run focused runtime, capability-manager, module-loader, and master checks.
- [x] Run `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm validate:schemas`, `pnpm validate:contracts`, and `pnpm check:platform-globals`.
- [x] Run Playwright and report any environment-specific blocker separately.
- [x] Inspect `git diff --check`, the final diff, and worktree status.
