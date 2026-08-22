# Verified ESM Module Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Load integrity-protected code-split ESM MicroApps from their original HTTPS base URL with complete graph verification.

**Architecture:** Extend the integrated manifest with per-module integrity metadata, generate that graph from production build artifacts, validate the declared graph in the runtime, install it into an enforced shim-mode ESM runtime, and import the original entry URL. Keep HTML-entry Module Federation unchanged and retain a direct URL path only when integrity is explicitly optional.

**Tech Stack:** TypeScript, JSON Schema 2020-12, Ajv standalone validators, `es-module-lexer`, `es-module-shims`, Subresource Integrity, Node.js test runner, Vitest.

**Spec:** `docs/superpowers/specs/2026-08-21-verified-esm-module-graph-design.md`

## Global Constraints

- Required-integrity execution must never run bytes that are not covered by the Camille-owned integrity-enforcing runtime.
- Relative imports must resolve against the original HTTPS module URL.
- Every statically reachable module must be declared and verified; computed dynamic imports fail closed.
- Development remains configurable through `transportPolicy.integrity: "optional"`.
- HTML-entry Module Federation behavior remains backward compatible.

---

### Task 1: Manifest contract

**Files:**

- Modify: `packages/schema-core/src/types.ts`
- Modify: `packages/schema-core/src/microapp-schema.ts`
- Modify: `packages/schema-core/src/index.platform-manifest.test.ts`
- Regenerate: `packages/schema-core/src/generated/validators.js`

**Interfaces:**

- Produces: `IntegratedMicroAppManifest.moduleIntegrity?: Record<string, IntegrityMetadata>`.
- Produces: schema validation that permits the field only on module entries and validates every digest.

- [x] **Step 1: Write failing schema tests** that accept relative and absolute module keys, reject malformed integrity objects, and reject `moduleIntegrity` on HTML entries.
- [x] **Step 2: Run `pnpm --filter @camille/schema-core test`** and confirm the new valid manifest fails because `moduleIntegrity` is unknown.
- [x] **Step 3: Add the TypeScript and JSON Schema fields** using the existing closed `integrity` definition and an `allOf` rule that confines the field to module entries.
- [x] **Step 4: Run `pnpm generate:validators` or the repository validator generation command**, then run schema tests and `pnpm check:validators`.

### Task 2: Verified graph loader

**Files:**

- Create: `packages/module-loader/src/verified-module-graph.ts`
- Modify: `packages/module-loader/src/index.ts`
- Modify: `packages/module-loader/src/index.test.ts`
- Modify: `packages/module-loader/package.json`
- Modify: `pnpm-lock.yaml`

**Interfaces:**

- Consumes: `IntegratedMicroAppManifest.moduleIntegrity`.
- Produces: `installModuleIntegrity?: (integrity: Readonly<Record<string, string>>) => void | Promise<void>` in `ModuleLoaderOptions`.
- Produces: `verifyModuleGraph(...)` that returns the normalized browser integrity map after digest and dependency-closure validation.

- [x] **Step 1: Write failing loader tests** proving code-split entries import their original URL, every reachable chunk is verified, undeclared/computed imports fail, and digest conflicts fail.
- [x] **Step 2: Run the focused Vitest files** and confirm failure under the current blob executor.
- [x] **Step 3: Add `es-module-lexer` as a direct dependency** and implement URL normalization, graph traversal, digest verification, origin checks, import-map installation, and conflict detection.
- [x] **Step 4: Replace blob and `trusted-url` execution** with required-integrity graph verification plus enforced original-URL import; keep optional-integrity direct import.
- [x] **Step 5: Run `pnpm --filter @camille/module-loader test` and typecheck** until all loader behavior passes.

### Task 3: Production graph generation

**Files:**

- Create: `packages/dev-tools/src/module-graph.ts`
- Modify: `packages/dev-tools/src/production.ts`
- Modify: `packages/dev-tools/package.json`
- Modify: `packages/dev-tools/test/production-catalog.test.mjs`
- Modify: `pnpm-lock.yaml`

**Interfaces:**

- Produces: `buildModuleIntegrityGraph(dist: string, entry: string)` returning entry bytes plus reachable relative file/digest pairs.
- Consumes: source manifests whose module `entry` is a relative file path.

- [x] **Step 1: Add failing Node tests** for recursive static/dynamic import hashing and rejection of escaping, bare, missing, and computed imports.
- [x] **Step 2: Run the dev-tools tests** and confirm module manifests are unsupported by the current federation-only generator.
- [x] **Step 3: Implement graph discovery and hashing** with `es-module-lexer`, path containment checks, and SHA-384 output.
- [x] **Step 4: Branch production normalization by `entryType`**, preserving classic HTML federation behavior, adding ESM federation graph integrity, and emitting module graph metadata for direct module entries.
- [x] **Step 5: Run `pnpm --filter @camille/dev-tools test` and typecheck**.

### Task 4: Documentation and full verification

**Files:**

- Modify: `README.md`
- Modify: `docs/implementation-status.md`
- Modify: `docs/platform-runtime-governance.md`
- Modify: `docs/html-entry-module-federation.md` if its comparison text requires correction.

**Interfaces:**

- Documents: production module graph contract, build behavior, development optional-integrity behavior, and immutable URL requirement.

- [x] **Step 1: Update user-facing documentation** to remove the blob/self-contained and `trusted-url` guidance and explain generated graph integrity.
- [x] **Step 2: Run focused schema, loader, and dev-tools test/typecheck commands**.
- [x] **Step 3: Run repository `pnpm verify`** and fix only regressions introduced by this change.
- [x] **Step 4: Review `git diff --check`, `git status`, and the final diff** for generated artifacts, accidental files, and contract consistency.
