# HTML Entry + Module Federation Verification

## Commands executed

A strict TypeScript compilation was run against the changed loader sources with the repository compiler constraints reproduced locally:

```text
target: ES2022
module: NodeNext
moduleResolution: NodeNext
strict: true
noUncheckedIndexedAccess: true
lib: ES2022, DOM
```

Command result:

```text
tsc -p /tmp/camille-check/tsconfig.json
exit code: 0
```

A Node.js runtime smoke test compiled and exercised the changed loader sources.

Covered behavior:

- HTML `<base>` and relative resource URL resolution;
- stylesheet discovery;
- marked federation remote discovery;
- ESM container `init` and `get` loading;
- lifecycle export adaptation;
- one-time initialization per container/share scope;
- HTML-entry loader integrity verification user;
- classic script-container loading through the global remote name.

Command result:

```text
node /tmp/camille-check/smoke.mjs
camille module-loader smoke: ok
exit code: 0
```

## Remaining repository gates

The GitHub connector does not provide a network-enabled checkout or GitLab pipeline execution. The following repository commands still need to run in CI or a normal checkout:

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm validate:schemas
pnpm test:e2e
```
