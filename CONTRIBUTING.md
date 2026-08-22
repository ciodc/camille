# Contributing

## Setup

```bash
pnpm install
pnpm build
```

Node 20 or newer (see `.nvmrc`), pnpm 9.15.9 via corepack.

## Before opening a merge request

```bash
pnpm verify
```

That is the whole list — about ten seconds. It runs lint, formatting, typecheck, every package
suite, contract and boundary checks, test-name and generated-validator checks, schema validation
with symbol linking, and a headless render of every route.

`pnpm verify:full` adds the slower gates CI also runs: app builds, bundle budgets, coverage
thresholds, license policy and Playwright.

## Working on a package

```bash
pnpm dev
```

Packages are TypeScript project references, so this watches the whole graph in one process: edit a
package and its dependents pick the change up immediately. `pnpm test` builds before running, so a
stale `dist` can no longer make a passing change look like a broken one.

## House style

The codebase favours dense single-line declarations for small contract types and expanded bodies
for logic with branches. Match the file you are editing. ESLint and Prettier enforce the
mechanical parts; they do not reformat the single-line contract style.

## Rules that are not negotiable

These exist because the platform's job is to be a trust boundary:

1. **Untrusted input is validated before use.** Anything crossing the network — manifests, schemas,
   catalogs, menus, HTML entries, SSR fragments — is validated against its contract first.
2. **Fetches across a boundary are bounded.** Origin allowlist, `credentials: "omit"`,
   `redirect: "error"`, pinned `accept`, timeout, and a byte cap. Copy an existing call site.
3. **Verification failures fail closed.** Never fall back to last-known-good on an integrity or
   signature failure; only on transport failure.
4. **The bytes verified are the bytes executed.** Never verify a URL and then fetch it again.
5. **Never parse HTML with regular expressions.** Use `DOMParser` and read the tree.
6. **New capabilities are added to `supportedCapabilities` in the host**, or the version gate is inert.
7. **No new browser globals in sub-app code.** `pnpm check:platform-globals` enforces this; if you
   need an exemption, you probably need a capability instead.

## Conventions worth knowing

- **Test files name the source they cover.** `foo.test.ts` covers `foo.ts`; a second suite for the
  same source is `foo.aspect.test.ts`. `pnpm check:test-names` enforces it.
- **Schema changes require regenerating validators.** `pnpm --filter @camille/schema-core
generate:validators`, then commit the result. `pnpm check:validators` fails when they drift.
- **Dev servers bind `127.0.0.1` and own one port each.** See the script table in the README.

## Changesets

Every merge request that changes a published package needs a changeset:

```bash
pnpm changeset
```

Releases are cut from `main` by the `publish-packages` job on a `v*` tag.
