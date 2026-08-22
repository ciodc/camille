# Verified Code-Split ESM Modules

Camille can load an ESM MicroApp from its original HTTPS URL while enforcing integrity across its complete code-split module graph. Relative imports keep the published entry as their resolution base. The enforced shim executes verified sources through generated `blob:` module URLs, but there is no unchecked native or blob execution path.

Use the direct path when a subapp build emits browser-resolvable ESM without Module Federation. The same graph protection is applied automatically to an HTML-entry Module Federation container whose `remoteType` is `module`.

## Source manifest

The source manifest identifies the built entry with a path relative to the subapp's `dist` directory:

```json
{
  "manifestVersion": "1.0.0",
  "id": "users",
  "version": "1.4.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entry": "assets/entry.js",
  "entryType": "module",
  "routes": [{ "path": "/users", "title": "Users" }],
  "capabilities": [],
  "routing": { "mode": "host" }
}
```

Do not hand-maintain `integrity` or `moduleIntegrity` in this source file. `camille-dev generate-catalog` walks the emitted graph and creates those fields from the exact production artifacts. A direct ESM application does not need `federation` or `remoteName` configuration.

For an HTML-entry ESM federation application, keep the normal `federation.remoteEntry` and `remoteType: "module"` source fields. Production generation hashes the remote entry and writes its descendant graph to `federation.moduleIntegrity`; development catalog generation removes those production digests.

## Generated production contract

For an entry that imports `./chunk.js`, production generation emits a normalized manifest like:

```json
{
  "entry": "https://assets.example.com/users/1.4.0/assets/entry.js",
  "entryType": "module",
  "integrity": {
    "algorithm": "sha384",
    "digest": "<entry digest>"
  },
  "moduleIntegrity": {
    "./chunk.js": {
      "algorithm": "sha384",
      "digest": "<chunk digest>"
    }
  }
}
```

`moduleIntegrity` may also use absolute HTTPS URLs. Relative keys resolve against the entry URL. Asset URLs must be immutable and versioned: Camille's integrity map is document-scoped, and Camille rejects a later attempt to assign a different digest to the same URL.

## Loader behavior

With the default required-integrity policy, the runtime:

1. resolves and validates every declared URL against the effective host and manifest origin allowlists;
2. fetches each reachable module and verifies its declared digest;
3. parses the graph and rejects undeclared, unreachable, bare, unsupported, or computed imports;
4. installs the map into a Camille-owned `es-module-shims` runtime configured with `shimMode: true`, `enforceIntegrity: true`, and `nativePassthrough: false`;
5. imports the original entry URL only through that verified runtime.

The validation request and execution request may be separate, but this does not create a verification gap: the enforced runtime applies the same digest again to the bytes used for module execution.

Camille owns initialization of the verified runtime and fails closed if another `importShim` runtime was installed first. This avoids depending on late native import-map behavior, which differs across browsers.

The loader's bounded `retries` setting is installed into the shim fetch hook for every verified graph URL. Transient network errors and retryable HTTP statuses are retried before `es-module-shims` records a failed module in its registry; retrying only around `importShim()` would reuse that cached rejection.

Hosts must allow `blob:` in CSP `script-src` and list every exact approved module origin in `connect-src`. Remote origins do not belong in `script-src`. Camille uses the pure-JavaScript `es-module-lexer/js` parser so verified graph inspection does not require `unsafe-eval` or `wasm-unsafe-eval`.

## Build restrictions

Production graph generation accepts static imports, re-exports, and literal dynamic imports such as `import("./lazy.js")`. It rejects:

- computed dynamic imports such as ``import(`./${name}.js`)``;
- bare package imports such as `import "react"`;
- remote, data, blob, or file imports;
- query strings and fragments on build-artifact imports;
- imports that lexically escape the application's `dist` directory or reach outside it through a symbolic link;
- missing or non-JavaScript artifacts.

Bundle dependencies into the application or emit browser-relative JavaScript chunks before publishing.

## Development policy

Loopback development can remain simple and fast by configuring:

```ts
transportPolicy: {
  allowInsecureLoopback: true,
  integrity: "optional"
}
```

Both switches are required, and the unsigned entry or federation remote must itself be an explicit-port `http://localhost` or `http://127.0.0.1` URL. Setting `integrity: "optional"` never permits an unsigned HTTPS module. Production hosts should keep the default HTTPS-only, required-integrity policy.
