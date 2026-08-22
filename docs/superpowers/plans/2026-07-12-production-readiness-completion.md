# Camille Production Readiness Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Complete the seven approved repository-local production-readiness slices while keeping secrets and deployment endpoints in validated environment configuration.

**Architecture:** Extend the existing platform kernel without breaking its public lifecycle and bridge contracts. Establish canonical validated manifests first, then layer routing, secure loading, host services, operations, quality controls, and GitLab delivery so each slice is independently testable.

**Tech Stack:** TypeScript, JSON Schema/Ajv, React, Vue, Vite, Vitest, Playwright, pnpm, OpenTelemetry-compatible adapters, GitLab CI.

## Global Constraints

- Preserve the existing `MicroAppModule`, `HostBridge`, Shadow Root, and master-ownership model.
- Trusted internal modules remain the execution model; hostile-code isolation is out of scope.
- Every remote input is validated before use and every privileged operation fails closed.
- No credentials, signing keys, telemetry endpoints, registry tokens, or deployment URLs are committed.
- Development uses local injectable adapters; production adapters require validated environment configuration.
- Each task adds focused tests before implementation and ends with package and root verification.

---

### Task 1: Canonical integrated manifest and contract validation

**Files:**

- Modify: `packages/schema-core/src/types.ts`
- Modify: `packages/schema-core/src/microapp-schema.ts`
- Modify: `packages/schema-core/src/index.ts`
- Modify: `packages/schema-core/src/validator.test.ts`
- Modify: `packages/schema-cli/src/index.ts`
- Modify: `packages/schema-cli/src/index.test.ts`
- Modify: `packages/bridge-core/src/index.ts`
- Create: `apps/examples/user-center/integrated-manifest.json`
- Create: `apps/examples/operations-dashboard/integrated-manifest.json`
- Modify: `scripts/validate-schemas.mjs`

**Interfaces:** Produces canonical `IntegratedMicroAppManifest`, `validateIntegratedManifest`, compatibility range checks, versioned capability declarations, event payload schemas, service declarations, permissions, allowed origins, integrity metadata, and cache policy.

- [x] Add failing validator tests for valid manifests and malformed versions, routes, capabilities, events, services, origins, integrity, and cache policies.
- [x] Implement the canonical TypeScript and JSON Schema contract and export it from `schema-core` and `bridge-core` without duplicating shapes.
- [x] Extend the CLI and root validation script to validate `integrated-manifest.json` files.
- [x] Add both example manifests and run schema-core, CLI, and root validation gates.

### Task 2: Browser routing and deterministic application retention

**Files:**

- Modify: `apps/master/src/kernel.ts`
- Modify: `apps/master/src/kernel.test.ts`
- Create: `apps/master/src/browser-router.ts`
- Create: `apps/master/src/browser-router.test.ts`
- Modify: `apps/master/src/main.tsx`

**Interfaces:** Produces `BrowserRouterAdapter.start()`, `stop()`, and `navigate()` plus kernel `resolve`, `replace`, not-found, redirect, and `cachePolicy: retain | unmount` behavior.

- [x] Add failing tests for initial deep links, `popstate`, redirects, nested path matching, not-found fallback, unauthorized routes, and unmount-on-leave.
- [x] Implement browser history subscription and deterministic route resolution without giving sub-apps router ownership.
- [x] Apply manifest cache policy during transitions and ensure failed navigation does not corrupt the current route.
- [x] Run master tests, typecheck, and build.

### Task 3: Controlled remote module loading

**Files:**

- Create: `packages/module-loader/package.json`
- Create: `packages/module-loader/src/index.ts`
- Create: `packages/module-loader/src/index.test.ts`
- Modify: `apps/master/src/main.tsx`
- Modify: `pnpm-workspace.yaml`

**Interfaces:** Produces `RemoteModuleLoader.load(manifest, signal)` with origin policy, integrity verifier, timeout, bounded retry, cache, runtime compatibility, and injectable dynamic importer.

- [x] Add failing tests for allowed and rejected origins, incompatible runtimes, integrity mismatch, timeout, retry exhaustion, cache hits, and invalid module exports.
- [x] Implement the loader with injectable fetch/import/integrity adapters and no `eval` or script-tag injection.
- [x] Keep local package loading as the development adapter and wire the master through the common loader interface.
- [x] Run loader and master verification.

### Task 4: Policy-backed host services and audit trail

**Files:**

- Modify: `packages/bridge-core/src/index.ts`
- Modify: `packages/capability-manager/src/index.ts`
- Modify: `packages/capability-manager/src/index.test.ts`
- Create: `packages/platform-services/package.json`
- Create: `packages/platform-services/src/index.ts`
- Create: `packages/platform-services/src/index.test.ts`
- Create: `packages/policy-engine/package.json`
- Create: `packages/policy-engine/src/index.ts`
- Create: `packages/policy-engine/src/index.test.ts`

**Interfaces:** Adds scoped HTTP, storage, dialog, notification, i18n, configuration, and feature-flag capabilities. Produces `PolicyEngine.authorize(request)` and structured `AuditSink.record(event)`.

- [x] Add failing tests for allow/deny policy decisions, service scope enforcement, URL/method restrictions, storage namespaces, immutable configuration, and audited rejected calls.
- [x] Implement adapter interfaces with in-memory development implementations and environment-backed construction hooks.
- [x] Extend capability assembly so every privileged call is policy checked, attributed, and auditable.
- [x] Run focused and root tests/typechecks.

### Task 5: Runtime operations and degradation

**Files:**

- Create: `packages/observability/package.json`
- Create: `packages/observability/src/index.ts`
- Create: `packages/observability/src/index.test.ts`
- Modify: `packages/sandbox-runtime/src/index.ts`
- Modify: `packages/sandbox-runtime/src/index.test.ts`
- Modify: `packages/capability-manager/src/index.ts`
- Modify: `apps/master/src/kernel.ts`

**Interfaces:** Produces OpenTelemetry-compatible `TelemetrySink`, correlation context, lifecycle/capability spans, `HealthRegistry`, `LoadBudget`, and `CircuitBreaker` with explicit degraded fallback states.

- [x] Add failing tests for correlation propagation, lifecycle timing, rejected-call telemetry, health transitions, budget violations, breaker open/half-open/closed behavior, and fallback isolation.
- [x] Implement framework-neutral telemetry records and injectable exporters without requiring a live collector.
- [x] Instrument sandbox, capabilities, loader, and master; enforce load budgets and isolate unhealthy apps.
- [x] Run focused and root verification.

### Task 6: Browser quality, contract coverage, and supply-chain controls

**Files:**

- Create: `e2e/master.spec.ts`
- Create: `playwright.config.ts`
- Modify: `package.json`
- Modify: `apps/master/vite.config.ts`
- Create: `scripts/check-contracts.mjs`
- Create: `scripts/check-bundles.mjs`
- Create: `scripts/check-platform-globals.mjs`
- Modify: `.gitlab/ci/quality.yml`

**Interfaces:** Adds root commands `test:e2e`, `validate:contracts`, `check:bundles`, and `check:platform-globals` plus deterministic bundle budgets and CI artifacts.

- [x] Add browser tests for deep links, back/forward, master navigation ownership, separate Shadow Roots, cross-framework events/state, cleanup, and failure fallback.
- [x] Add contract validation for manifest components, data sources, permissions, topics, namespaces, and services.
- [x] Split framework/vendor and sub-app chunks; fail CI when configured gzip budgets are exceeded.
- [x] Add direct-global-access checks, CSP documentation/configuration, dependency audit, license allowlist, and CycloneDX SBOM generation.
- [x] Run all quality commands and the complete root gate.

### Task 7: Configurable GitLab delivery and rollback

**Files:**

- Modify: `.gitlab-ci.yml`
- Modify: `.gitlab/ci/quality.yml`
- Modify: `.gitlab/ci/release.yml`
- Create: `.gitlab/ci/deploy.yml`
- Create: `scripts/validate-release-env.mjs`
- Create: `scripts/publish-schemas.mjs`
- Create: `scripts/promote-schemas.mjs`
- Create: `scripts/rollback-schemas.mjs`
- Create: `docs/gitlab-operations.md`
- Modify: `docs/developer-guide.md`
- Modify: `docs/implementation-status.md`

**Interfaces:** Provides protected, configurable package publication, schema artifact publication/promotion/rollback, review environments, provenance/signature hooks, environment validation, and operator runbooks.

- [x] Add script tests or dry-run fixtures for missing variables, artifact manifests, promotion, and rollback.
- [x] Implement dry-run-by-default scripts using injected object-store and signing commands; require protected variables for mutation.
- [x] Add GitLab jobs for security, SBOM, publish, review, staging, manual production promotion, and rollback.
- [x] Document required variables, permissions, failure recovery, and local dry runs.
- [x] Run YAML/static validation where available plus the complete repository gate.

### Task 8: Final reconciliation

**Files:**

- Modify: `README.md`
- Modify: `docs/developer-guide.md`
- Modify: `docs/implementation-status.md`
- Modify: this plan

**Interfaces:** Produces an evidence-backed final status with no roadmap item marked complete unless its verification passes.

- [x] Reconcile documentation against source and test evidence.
- [x] Run `pnpm validate:schemas`, `pnpm validate:contracts`, `pnpm test`, `pnpm typecheck`, `pnpm build`, `pnpm check:bundles`, `pnpm check:platform-globals`, and `pnpm test:e2e`.
- [x] Record unavoidable external activation steps separately from repository-local completion.
