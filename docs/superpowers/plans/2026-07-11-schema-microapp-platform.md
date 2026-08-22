# Schema MicroApp Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-oriented, schema-driven MicroApp foundation with validated contracts, component resolution, React rendering, examples, and GitLab CI.

**Architecture:** A pnpm workspace separates the schema contract, framework-neutral component registry, and React runtime. Example microapps consume only public package APIs, while the root validation command and GitLab pipeline enforce schemas and package quality.

**Tech Stack:** TypeScript, pnpm workspaces, Vitest, Ajv, React, Vite, GitLab CI.

## Global Constraints

- Keep package boundaries explicit and avoid application-specific behavior in the runtime.
- Schema input must be validated before rendering.
- Data sources and permissions are symbolic contracts; network and identity integrations remain host concerns.
- Do not introduce deployment credentials or environment-specific URLs.

---

### Task 1: Workspace and schema-core

**Files:** root workspace configuration; `packages/schema-core/**`; schema examples.

**Interfaces:** Produces `validateMicroAppSchema`, `assertMicroAppSchema`, and shared schema types.

- [ ] Write validator tests for accepted and rejected schemas.
- [ ] Run the focused tests and confirm they fail because the package is missing.
- [ ] Implement the JSON Schema contract and typed validator.
- [ ] Run the focused tests and typecheck.

### Task 2: component-registry

**Files:** `packages/component-registry/**`.

**Interfaces:** Produces `ComponentRegistry`, registration metadata, and deterministic resolution errors.

- [ ] Write registry behavior tests and confirm red.
- [ ] Implement registration, duplicate protection, and resolution.
- [ ] Run focused tests and typecheck.

### Task 3: microapp-runtime

**Files:** `packages/microapp-runtime/**`.

**Interfaces:** Consumes schema-core and component-registry; produces `MicroAppRenderer` and permission-aware recursive rendering.

- [ ] Write runtime tests for rendering, permissions, and invalid schema handling; confirm red.
- [ ] Implement the minimal React runtime.
- [ ] Run focused tests and typecheck.

### Task 4: examples, validation CLI, and GitLab CI

**Files:** `apps/examples/**`, `scripts/validate-schemas.mjs`, `.gitlab-ci.yml`, `.gitlab/ci/**`, documentation.

**Interfaces:** Root scripts `validate:schemas`, `test`, `typecheck`, and `build` form the CI contract.

- [ ] Add valid and deliberately malformed fixture coverage for the validation command.
- [ ] Add an user-center example shell and schema.
- [ ] Add DAG-style GitLab validation, test, build, and package jobs.
- [ ] Verify install, schema validation, tests, typecheck, and build from the repository root.
