# HTML Entry + Module Federation Runtime Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a backward-compatible HTML-entry loader that discovers and verifies a Module Federation container and adapts its exposed module to Camille's existing lifecycle runtime.

**Architecture:** Extend the integrated manifest with an additive HTML/federation descriptor. Keep the master kernel, sandbox, capability bridge, and Shadow Root ownership unchanged; place HTML parsing and container protocol handling inside `@camille/module-loader`, then dispatch local and remote manifests through one host-facing loader.

**Tech Stack:** TypeScript 5.7+, pnpm workspace, Vitest, JSON Schema 2020-12 with Ajv strict mode, browser Fetch/Crypto/Subresource Integrity APIs, Module Federation `init`/`get` container protocol.

## Global Constraints

- Existing local package-entry manifests remain valid.
- Remote HTML, base, style, preload, and federation URLs must stay inside `allowedOrigins`.
- HTML and remote-entry integrity verification is mandatory.
- HTML body and unmarked scripts are never executed or inserted.
- The exposed remote must implement `MicroAppModule`.
- The master remains the owner of routing, permissions, lifecycle, bridge capabilities, and Shadow Root creation.

---

### Task 1: Extend the integrated manifest

**Files:**

- Modify: `packages/schema-core/src/types.ts`
- Modify: `packages/schema-core/src/microapp-schema.ts`
- Modify: `packages/bridge-core/src/index.ts`
- Test: `packages/schema-core/src/html-entry-manifest.test.ts`

- [x] Add `entryType`, `federation`, remote type, share scope, and integrity contracts.
- [x] Require federation metadata for HTML entries while retaining existing module manifests.
- [x] Add Ajv-strict conditional validation and focused tests.

### Task 2: Parse HTML deployment entries

**Files:**

- Create: `packages/module-loader/src/html-entry.ts`
- Test: `packages/module-loader/src/html-entry.test.ts`

- [x] Resolve the entry URL and first base URL.
- [x] Collect stylesheet and module-preload assets.
- [x] Discover exactly one explicitly marked federation script.
- [x] Parse script SRI and reject ambiguous declarations.

### Task 3: Implement the federation container protocol

**Files:**

- Create: `packages/module-loader/src/module-federation.ts`
- Test: `packages/module-loader/src/module-federation.test.ts`

- [x] Support classic global and ESM containers.
- [x] Initialize host share scopes once per container/scope.
- [x] Resolve the exposed module factory and validate its lifecycle export.
- [x] Support abort-aware script loading with SRI.

### Task 4: Integrate HTML loading into the remote loader

**Files:**

- Modify: `packages/module-loader/src/index.ts`
- Modify: `packages/module-loader/src/index.test.ts`

- [x] Verify HTML and remote entry integrity.
- [x] Enforce resource-origin policy and HTML size/content-type limits.
- [x] Reject HTML/manifest remote mismatches.
- [x] Project declared stylesheets into the MicroApp Shadow Root and remove them on unmount.
- [x] Preserve timeout, retry, telemetry, and cache behavior.

### Task 5: Add host dispatch and master integration

**Files:**

- Create: `packages/module-loader/src/integrated-loader.ts`
- Test: `packages/module-loader/src/integrated-loader.test.ts`
- Modify: `packages/module-loader/package.json`
- Modify: `apps/master/src/main.tsx`

- [x] Dispatch package specifiers to local adapters.
- [x] Dispatch HTTPS and HTML manifests to the remote loader.
- [x] Keep current React and Vue demos on their unchanged local path.

### Task 6: Document and verify

**Files:**

- Modify: `README.md`
- Create: `docs/html-entry-module-federation.md`
- Create: `docs/superpowers/specs/2026-07-12-html-entry-module-federation-design.md`

- [x] Document the manifest, HTML, remote export, security, and host contracts.
- [x] Run a strict TypeScript source compilation against the changed loader interfaces.
- [x] Run a runtime smoke test covering HTML resolution, federation loading, one-time initialization, integrity usering, and lifecycle adaptation.
- [ ] Run the complete repository `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm validate:schemas` gates in a network-enabled checkout or GitLab pipeline.
