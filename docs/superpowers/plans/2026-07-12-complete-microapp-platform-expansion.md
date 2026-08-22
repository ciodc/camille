# Complete MicroApp Platform Expansion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the complete framework-comparison findings as one coherent Camille runtime and governance expansion.

**Architecture:** Extend the canonical manifest and bridge contracts, add a focused `@camille/platform-runtime` package for policies and orchestration, integrate lifecycle and instance identity into `sandbox-runtime`, and expose runtime state through a development inspector. Existing local and HTML-entry Module Federation paths remain backward compatible.

**Tech Stack:** TypeScript 5.7, pnpm workspaces, Vitest, DOM/Service Worker browser APIs, JSON Schema 2020-12.

## Global Constraints

- Preserve existing manifests and local React/Vue demos.
- No executable code in JSON manifests.
- All remote resources remain origin- and integrity-controlled.
- Iframe mode is the only lower-trust JavaScript boundary.
- Plugin hooks cannot bypass validation, integrity, policy, capability, or audit enforcement.
- All new behavior ships in the existing feature branch and draft PR.

---

### Task 1: Extend the canonical contracts

**Files:**

- Modify: `packages/schema-core/src/types.ts`
- Modify: `packages/schema-core/src/microapp-schema.ts`
- Modify: `packages/bridge-core/src/index.ts`
- Test: `packages/schema-core/src/platform-manifest.test.ts`

**Interfaces:** Produces isolation, routing, prefetch, shared-dependency, instance, composition, budget, compatibility, rollout, SSR, and offline-cache manifest contracts; adds instance-aware lifecycle and route bridge contracts.

- [ ] Add failing manifest validation tests for each new policy object.
- [ ] Add TypeScript contracts and strict JSON Schema definitions.
- [ ] Preserve defaults for legacy manifests.
- [ ] Export contracts from `bridge-core`.

### Task 2: Add the platform runtime governance package

**Files:**

- Create: `packages/platform-runtime/package.json`
- Create: `packages/platform-runtime/tsconfig.json`
- Create: `packages/platform-runtime/src/index.ts`
- Create: `packages/platform-runtime/src/index.test.ts`

**Interfaces:** Produces `PrefetchScheduler`, `SharedDependencyGovernor`, `RuntimePluginManager`, `RolloutResolver`, `CompositionGuard`, `CompatibilityPolicy`, `RuntimeBudgetMonitor`, `RuntimeInspector`, `IframeMicroAppModule`, `ServiceWorkerPolicy`, and SSR contract helpers.

- [ ] Write policy and orchestration tests first.
- [ ] Implement network-aware idle/visible/hover/eager prefetch without business-code execution.
- [ ] Implement shared dependency conflict/fallback decisions.
- [ ] Implement usered, fail-closed plugin hooks.
- [ ] Implement deterministic tenant/cohort rollout and last-known-good fallback.
- [ ] Implement nesting depth and child allowlists.
- [ ] Implement runtime budget sampling and inspector snapshots.
- [ ] Implement iframe lifecycle with postMessage bridge and sandbox allowlists.
- [ ] Implement versioned service-worker cache strategy and SSR descriptor validation.

### Task 3: Expand lifecycle and multi-instance behavior

**Files:**

- Modify: `packages/sandbox-runtime/src/index.ts`
- Modify: `packages/sandbox-runtime/src/index.test.ts`

**Interfaces:** Consumes instance-aware `MicroAppMountContext`; produces `suspend`, `resume`, `snapshot`, `restore`, and exact cache policy behavior.

- [ ] Add failing tests for distinct instance scopes and suspend/resume/snapshot lifecycle.
- [ ] Add `instanceId` and lifecycle state transitions.
- [ ] Preserve existing mount/activate/deactivate/unmount behavior.
- [ ] Emit instance-aware telemetry, health, budgets, and circuit-breaker keys.

### Task 4: Wire host orchestration and DevTools

**Files:**

- Modify: `apps/master/package.json`
- Modify: `apps/master/src/main.tsx`
- Create: `apps/master/src/platform-runtime.ts`

**Interfaces:** Consumes manifests and modules; registers runtime instances, exposes development inspector state, applies rollout/composition/dependency policies, and selects iframe or Shadow DOM loading.

- [ ] Add a platform-runtime factory for the master.
- [ ] Register each mounted application and lifecycle transition with the inspector.
- [ ] Expose development-only `window.__CAMILLE_DEVTOOLS__`.
- [ ] Keep production globals disabled.

### Task 5: Document and verify the integrated platform

**Files:**

- Create: `docs/platform-runtime-governance.md`
- Modify: `README.md`
- Modify: `docs/implementation-status.md`
- Modify: PR #1 description

**Interfaces:** Documents defaults, migration, security boundaries, operations, and all framework-comparison findings.

- [ ] Document every manifest policy and runtime service.
- [ ] Mark the prior deferred scope that is now implemented.
- [ ] Inspect the final branch diff for unrelated files.
- [ ] Run available TypeScript/source smoke verification; disclose unavailable full CI gates.
