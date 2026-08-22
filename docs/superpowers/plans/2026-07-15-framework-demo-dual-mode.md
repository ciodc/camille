# Framework Demo Dual-Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a real `camille-dev` remote mode to the framework demo without changing its existing integrated local-module walkthrough.

**Architecture:** The existing host retains its checked-in local catalog and `createIntegratedModuleLoader` path. A generated catalog URL selects a remote loader path, while each Vite subapp emits and exposes a Federation remote containing the same `MicroAppModule` adapter used in integrated mode. Root scripts and Camille configs make the remote lifecycle reproducible from `main`.

**Tech Stack:** pnpm workspace, Vite 8, React 19, Vue 3, `@originjs/vite-plugin-federation`, `@camille/host-config`, `@camille/module-loader`, `@camille/dev-tools`.

## Global Constraints

- Preserve `pnpm dev:framework` as the integrated local-module walkthrough.
- Add `pnpm dev:framework:remote` as the real remote-development entry point.
- Keep host-owned routing, menu projection, history, and mount-target ownership.
- Expose only the existing `MicroAppModule` adapters from subapps.
- Use loopback-only HTTP during development and no credentials.
- Maintain valid source manifests for `camille-dev check-production` and `generate-catalog`.

---

### Task 1: Add reusable remote-mode host selection

**Files:**

- Create: `apps/framework-demo/src/runtime-mode.ts`
- Create: `apps/framework-demo/src/runtime-mode.test.ts`
- Modify: `apps/framework-demo/src/main.tsx`

**Interfaces:**

- Produces: `resolveFrameworkDemoRuntime(catalogUrl: string | undefined): { catalogUrl: string; mode: "integrated" | "remote" }`.
- Consumes: `import.meta.env.VITE_CAMILLE_CATALOG_URL`.

- [ ] **Step 1: Write the failing test**

```ts
expect(resolveFrameworkDemoRuntime(undefined)).toEqual({
  catalogUrl: "/camille-catalog.json",
  mode: "integrated"
});
expect(resolveFrameworkDemoRuntime("/camille-dev-catalog.json")).toEqual({
  catalogUrl: "/camille-dev-catalog.json",
  mode: "remote"
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @camille/framework-demo test -- runtime-mode.test.ts`

Expected: FAIL because the module and test script do not yet exist.

- [ ] **Step 3: Write minimal implementation**

```ts
export function resolveFrameworkDemoRuntime(catalogUrl?: string) {
  return catalogUrl ? { catalogUrl, mode: "remote" as const } : { catalogUrl: "/camille-catalog.json", mode: "integrated" as const };
}
```

Use the result in `main.tsx`: preserve the local module map only for integrated mode and select `createRemoteModuleLoader` for remote mode.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @camille/framework-demo test -- runtime-mode.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/framework-demo/src/runtime-mode.ts apps/framework-demo/src/runtime-mode.test.ts apps/framework-demo/src/main.tsx apps/framework-demo/package.json
git commit -m "feat: add framework demo remote host mode"
```

### Task 2: Emit React and Vue Federation remotes

**Files:**

- Modify: `apps/framework-demo-react-subapp/package.json`
- Modify: `apps/framework-demo-react-subapp/vite.config.ts`
- Create: `apps/framework-demo-react-subapp/camille.manifest.json`
- Modify: `apps/framework-demo-vue-subapp/package.json`
- Modify: `apps/framework-demo-vue-subapp/vite.config.ts`
- Create: `apps/framework-demo-vue-subapp/camille.manifest.json`

**Interfaces:**

- Produces: `remoteEntry.js` from each subapp build.
- Exposes: `./microapp` containing `reactUsersMicroApp` or `vueOperationsMicroApp`.
- Consumes: `CAMILLE_DEV_PORT` through Vite’s `VITE_CAMILLE_DEV_PORT` alias.

- [ ] **Step 1: Write the failing artifact assertions**

Add a root-level Node test that builds each subapp and checks `dist/remoteEntry.js` plus the required source-manifest federation metadata.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test apps/framework-demo/test/remote-artifacts.test.mjs`

Expected: FAIL because neither Vite config emits `remoteEntry.js`.

- [ ] **Step 3: Add Federation configuration and manifests**

Configure `@originjs/vite-plugin-federation` in both Vite configs with a stable `remoteEntry.js` and `./microapp` exposure. Add script aliases that bind Vite to the port allocated by `camille-dev`; leave the existing fixed-port standalone scripts unchanged. Add valid integrated-manifest metadata with `federation.remoteEntry`, `remoteName`, `exposedModule`, and `remoteType`.

- [ ] **Step 4: Run artifact test and typechecks**

Run: `node --test apps/framework-demo/test/remote-artifacts.test.mjs && pnpm --filter @camille/framework-demo-react-subapp typecheck && pnpm --filter @camille/framework-demo-vue-subapp typecheck`

Expected: PASS, with each `dist/remoteEntry.js` present.

- [ ] **Step 5: Commit**

```bash
git add apps/framework-demo-react-subapp apps/framework-demo-vue-subapp apps/framework-demo/test/remote-artifacts.test.mjs package.json pnpm-lock.yaml
git commit -m "feat: expose framework demo federation remotes"
```

### Task 3: Wire Camille development and production configs

**Files:**

- Create: `config/camille-dev-apps.json`
- Create: `config/camille-apps.json`
- Modify: `package.json`
- Create: `apps/framework-demo/test/dev-config.test.mjs`

**Interfaces:**

- Consumes: `camille-dev all`, `camille-dev check-configs`, `camille-dev build-remotes`, `camille-dev generate-catalog`, and `camille-dev check-production`.
- Produces: `/camille-dev-catalog.json` in `apps/framework-demo/public` during remote mode.

- [ ] **Step 1: Write failing project-config validation test**

```js
const project = await loadCamilleDevProject(workspaceRoot);
assert.equal(project.host.id, "@camille/framework-demo");
assert.equal(project.host.publicDirectory, "public");
assert.deepEqual(
  project.applications.map(({ id }) => id),
  ["@camille/framework-demo-react-subapp", "@camille/framework-demo-vue-subapp"]
);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test apps/framework-demo/test/dev-config.test.mjs`

Expected: FAIL because the project config files do not exist.

- [ ] **Step 3: Add config and root commands**

Create the paired development/production config files. Set host source/public paths, the remote catalog path, source manifests, Vite-specific environment aliases, route prefixes, remote names, isolation, and cache policy. Add root commands for remote development and checks.

- [ ] **Step 4: Run configuration and production checks**

Run: `pnpm dev:framework:remote:check && pnpm build:framework-demo:remotes && pnpm generate:framework-demo:catalog && pnpm check:framework-demo:production`

Expected: PASS; production files are generated under the configured output directory.

- [ ] **Step 5: Commit**

```bash
git add config package.json apps/framework-demo/test/dev-config.test.mjs
git commit -m "feat: configure framework demo remote lifecycle"
```

### Task 4: Document and verify both modes

**Files:**

- Modify: `apps/framework-demo/README.md`

**Interfaces:**

- Documents: integrated mode, remote mode, expected ports, generated catalog behavior, and cleanup.

- [ ] **Step 1: Update README**

Add a two-row mode table. State that integrated mode uses local package adapters, while remote mode starts one live subapp and serves the other from cache. Include exact commands for both modes and remote validation.

- [ ] **Step 2: Run focused verification**

Run: `pnpm --filter @camille/framework-demo test && pnpm --filter @camille/dev-tools test && pnpm --filter @camille/framework-demo... typecheck && pnpm build:framework-demo:remotes && pnpm check:framework-demo:production`

Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/framework-demo/README.md
git commit -m "docs: explain framework demo dual modes"
```

## Self-Review

- Spec coverage: Task 1 preserves integrated mode and introduces host selection; Task 2 supplies the remote artifacts; Task 3 wires development/production lifecycle; Task 4 documents and verifies both paths.
- Placeholder scan: no TODO/TBD or implicit implementation steps remain.
- Type consistency: the host-mode interface is confined to Task 1; Vite-generated remote entries and manifest metadata are the exact inputs consumed by Tasks 2 and 3.
