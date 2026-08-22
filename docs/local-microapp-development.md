# Local Microapp Development with Camille Dev Tools

`@camille/dev-tools` runs a Camille host with either every microapp live or one selected live microapp. It allocates subapp ports dynamically, generates the development catalog only after servers are ready, and serves inactive applications from a disposable local build cache when selected-app mode is used.

The host is the only process with a configured port. Subapp and cache-gateway ports are assigned from currently available loopback ports on every run.

## When to use each mode

| Goal                                                   | Command                                           |
| ------------------------------------------------------ | ------------------------------------------------- |
| Run the host with every app live                       | `camille-dev all --project-root .`                |
| Work on one app with the host and cached inactive apps | `camille-dev app --project-root . --app <app-id>` |
| Run every remote without the host                      | `camille-dev remotes --project-root .`            |
| Validate Vue development-server settings               | `camille-dev check-configs --project-root .`      |
| Validate a generated live catalog                      | `camille-dev check-catalog --project-root .`      |
| Inspect, prune, or clear the cache                     | `camille-dev cache <status                        | prune | clear> --project-root .` |

Start with `all` for the simplest local workflow: every configured app is live and no cache gateway is started. Use selected-app mode when a larger workspace makes starting every app costly. The selected app keeps its framework development server and HMR; inactive apps load through Camille's cache gateway and do not provide HMR until selected.

## Separate repositories and remote applications (planned)

You do not need to clone every subapp to develop one subapp locally. The intended model has two application modes. `mode` and `manifestUrl` are not accepted by the current dev-tools config yet; this section documents the next configuration contract.

- `local`: the application has a checked-out `source` directory. Camille starts its development server, so it has HMR.
- `remote`: the application has no local source directory. Camille loads its published manifest and bundle directly.

For example, keep only the application being edited on disk:

```json
{
  "applications": [
    {
      "id": "manager-users",
      "mode": "local",
      "source": "../manager-users",
      "buildScript": "build:camille",
      "serveScript": "serve:camille"
    },
    {
      "id": "manager-role",
      "mode": "remote",
      "manifestUrl": "https://config.example.com/camille/manifests/manager-role.json"
    }
  ]
}
```

```bash
camille-dev app --project-root . --app manager-users
```

Only `manager-users` needs a local checkout. The host loads `manager-role` from its remote manifest, so it needs neither that repository nor a local cache entry. The local cache remains useful only when source repositories are available locally.

## Project configuration

Create `config/camille-dev-apps.json` in the consuming project:

```json
{
  "host": {
    "id": "manager-host",
    "port": 8092,
    "startScript": "serve",
    "source": "apps/manager-host",
    "publicDirectory": "public",
    "environment": {
      "VITE_CAMILLE_CATALOG_URL": "${CAMILLE_CATALOG_URL}",
      "VITE_CAMILLE_REMOTE_ORIGINS": "${CAMILLE_REMOTE_ORIGINS}"
    }
  },
  "catalogPath": "/camille-dev-catalog.json",
  "cache": {
    "directory": ".camille/cache/dev-remotes",
    "buildConcurrency": 2,
    "backgroundConcurrency": 1,
    "maxBytes": 5368709120
  },
  "applications": [
    {
      "id": "manager-users",
      "source": "apps/manager-users",
      "manifestPath": "/camille.manifest.json",
      "buildScript": "build:camille",
      "serveScript": "serve:camille",
      "reactRefresh": true,
      "checkScript": "check:camille",
      "environment": {
        "VITE_CAMILLE_DEV_PORT": "${CAMILLE_DEV_PORT}",
        "VITE_CAMILLE_REACT_REFRESH": "${CAMILLE_REACT_REFRESH}"
      },
      "fingerprintFiles": ["tooling/build.config.mjs"],
      "fingerprintEnvironment": ["CAMILLE_THEME"]
    }
  ]
}
```

Do not add `port` to an application entry. Camille rejects fixed subapp ports and passes an allocated port to the selected framework server through `CAMILLE_DEV_PORT`.

The development inventory supplements `config/camille-apps.json`. Each enabled application must exist in both files. The production catalog remains the source for route prefixes, Module Federation container names, isolation, and cache policy; the development inventory supplies source locations and commands. `host.source` and `host.publicDirectory` default to `apps/<host-id>` and `public`, so existing projects need no migration.

When consuming `@camille/dev-tools` directly from a local pnpm workspace, build it before invoking its binary. Consumer scripts can keep this mechanical:

```json
{
  "scripts": {
    "prepare:microapp-dev": "pnpm --filter '@camille/dev-tools...' build",
    "dev:microapps:app": "pnpm prepare:microapp-dev && camille-dev app --project-root .",
    "dev:microapps": "pnpm prepare:microapp-dev && camille-dev all --project-root .",
    "dev:microapps:cache:status": "pnpm prepare:microapp-dev && camille-dev cache status --project-root ."
  },
  "devDependencies": {
    "@camille/dev-tools": "workspace:*"
  }
}
```

Start the all-live workflow first:

```bash
pnpm dev:microapps
```

For selected-app/cached mode, run an app with an explicit named argument:

```bash
pnpm dev:microapps:app --app manager-users
```

Each application source directory must contain:

- `package.json` with the configured build and serve scripts;
- `camille.manifest.json` as the environment-neutral manifest source;
- a build that emits `dist/index.html` and the relative `federation.remoteEntry` declared in its source manifest;
- a development server that exposes `public/camille.manifest.json`.

`@camille/dev-tools` is framework-neutral. It supplies `CAMILLE_DEVELOPMENT`, `CAMILLE_DEV_PORT` to a live app, `CAMILLE_HOST_ORIGIN`, `CAMILLE_CATALOG_URL`, and `CAMILLE_REMOTE_ORIGINS` as a JSON array containing the exact allocated manifest origins. Use `environment` aliases when a framework exposes only prefixed variables, such as `VITE_*` or `VUE_APP_*`; `${NAME}` resolves a supplied Camille variable. Hosts should add those generated origins to their development-only manifest allowlist instead of allowing every loopback port. `check-configs` runs optional per-application `checkScript` commands and otherwise performs only generic project validation.

### Vite remotes

Vite subapps can use the shared adapter instead of maintaining a local federation entry module:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { camilleViteRemote } from "@camille/dev-tools/vite";

export default defineConfig({
  plugins: [react(), camilleViteRemote("/src/microapp.tsx")]
});
```

Set `"reactRefresh": true` on a React application in `camille-dev-apps.json` to enable React Refresh for its live Vite remote. It defaults to `false`, so Vue and other Vite apps need no framework-specific configuration. Dev-tools exposes that boolean as `CAMILLE_REACT_REFRESH`; map it to `VITE_CAMILLE_REACT_REFRESH` only when the Vite adapter needs it.

The MicroApp module should import the CSS it owns. During integrity-optional Vite development, Camille captures newly injected `style[data-vite-dev-id]` elements, removes them from the host document, projects them into the MicroApp shadow root, and mirrors HMR updates. This works for both HTML-federation and direct-ESM development entries. Production continues to use the stylesheet assets declared by the built HTML entry.

Keep the host port stable and fail if its framework silently changes the port. Catalog URLs are readiness-confirmed; they must never point to a framework's automatically incremented fallback port.

## Selected-app startup

Run:

```bash
camille-dev app --project-root . --app manager-users
```

Startup proceeds in this user:

1. Validate the project inventory and confirm that the configured host port is available.
2. Fingerprint application sources, the build script, declared files and environment variables, the project lockfile, and recursively linked workspace dependencies.
3. Start the cache gateway on an available loopback port.
4. Start the selected app on another available port and wait for its manifest.
5. Write a mixed catalog containing the live selected app and gateway manifests for inactive apps.
6. Start the host and wait for port `8092`.
7. Warm missing inactive cache entries in the background.

After host readiness succeeds, Camille prints the confirmed browser URL:

```text
Camille host ready. Visit http://localhost:8092
```

The message is emitted only after the configured host port responds successfully.

Opening a cold inactive route waits for that application's queued or running build. Foreground builds for other applications are selected before background work that has not started, and requests for the same application fingerprint share one build. A successfully validated build is atomically promoted into the cache; an incomplete build is never published.

If an older valid fingerprint exists, Camille serves it while the replacement builds. When the replacement succeeds, subsequent catalog or manifest requests in the same session use the new fingerprint.

## Cache behavior

The default cache is `.camille/cache/dev-remotes/v1`. Its location and size limit come from the development configuration. It is generated state and can be removed at any time.

Every `camille-dev app`, `all`, or `remotes` startup removes disposable data under `.camille/tmp/` and `.camille/state/` before allocating the new session. Reusable bundles under `.camille/cache/` are preserved; clear them explicitly only when a cold rebuild is required.

Camille also holds a project-local development lock for the lifetime of the coordinator. A second coordinator is rejected even if the first coordinator's host process has already stopped. On cache open, entries missing `index.html`, `remoteEntry.js`, or `camille.manifest.json` are discarded and rebuilt on demand instead of being advertised as cache hits.

```bash
camille-dev cache status --project-root .
camille-dev cache prune --project-root .
camille-dev cache clear --project-root .
```

Fingerprints include:

- application source and configuration, excluding generated `dist` output;
- the consuming project's `pnpm-lock.yaml`;
- linked workspace dependencies reachable from the application's package manifest, including their built output.

This means a local Camille runtime change invalidates affected cached applications even when the consuming project's lockfile does not change.

Cache index updates are serialized, so foreground and background builds can finish concurrently without overwriting one another. Pruning retains desired and last-known-good fingerprints before removing least-recently-used entries.

## Separate host and remote terminals

To run remotes separately, start them first:

```bash
camille-dev remotes --project-root .
```

After all remote manifests are ready, this command writes the development catalog. In a second terminal, validate it before starting the host:

```bash
camille-dev check-host --project-root .
camille-dev check-catalog --project-root .
VUE_APP_CAMILLE_DEVELOPMENT=true \
VUE_APP_CAMILLE_CATALOG_URL=/camille-dev-catalog.json \
pnpm --filter manager-host serve
```

`check-catalog` rejects a missing or stale catalog and confirms that every configured manifest is reachable. Do not start the host-only process against a catalog left by an earlier stopped session.

## Generated files and Git

Ignore development state and generated public metadata:

```gitignore
/.camille/
apps/*/public/camille.manifest.json
apps/manager-host/public/camille-dev-catalog.json
```

Production bundles and deployment catalogs are still produced by CI. The local cache is not a release artifact and must not be copied into the host's public directory.

## Troubleshooting

### Module Federation container was not found

Check the generated manifest's `federation.remoteName` against the container name emitted by the subapp's Module Federation plugin. Then request `federation.remoteEntry` directly and confirm it returns JavaScript from the current generated port.

Do not configure a fixed fallback port. If a previous framework server is still listening, stop that process and restart the Camille command so it publishes a newly confirmed origin.

### Host cannot load the development catalog

For the two-terminal workflow, keep `camille-dev remotes` running before starting the host. Run `camille-dev check-catalog --project-root .` to identify a missing application or unavailable manifest.

### An inactive application keeps old code

Run `camille-dev cache status --project-root .` and verify that the application's linked workspace dependency is installed through the consuming pnpm workspace. Clear the disposable cache if package links or build outputs were changed outside the fingerprinted workspace graph.

If a cached bundle was interrupted or removed externally, restart the development command. Startup reconciliation removes the incomplete record, and the next route request rebuilds that application.

### Ctrl-C leaves a framework server

Camille terminates the process groups it starts and clears `.camille/state/session.json`. A server that predates the current session is not owned by Camille; locate it by its listening port and stop it separately.

## Production boundary

## Legacy Vue migration boundary

Camille owns reusable lifecycle, route synchronization, manifest loading, and host bootstrap adapters. A consuming application keeps only its business-specific legacy entry point, router instance, permission mapping, session keys, and menu rendering.

Do not create per-app wrappers around `createEmbeddedRouteSynchronizer`; import the Camille adapter directly. For Qiankun-era Vue applications, use Camille's legacy Vue adapter rather than copying `mount`, `unmount`, global-state, and cleanup code into every sub-app. This keeps a framework migration compatible with independently deployed microapps while leaving application behavior in its own repository.

Host applications should likewise configure Camille's Vue host bootstrap with their router, catalog URL, authorization mapping, session bridge, and menu callback instead of maintaining a forked runtime kernel.

Development mode explicitly allows loopback HTTP and optional integrity. Production transport policy remains HTTPS-only with required integrity. Do not reuse development catalogs, gateway URLs, or cached artifacts for deployment.

## Independent production releases

Production targets are deliberately independent. Use `camille-dev build` with exactly one target selector: `--host` for the host, or `--app <application-id>` for one enabled subapp. A host build does not build subapps, and a subapp build runs only that subapp's configured prerequisites and build script.

For a compatible subapp release, the CI release sequence is:

```text
Build one subapp → publish its assets → generate catalog → publish page config.
```

The page-config job reads each enabled remote's existing build output, then writes `catalog.json` and `manifests/*.json` to the configured `catalogOutputDirectory` (by default, `dist/camille-page-config`). For HTML-entry applications it hashes `dist/index.html` and the declared Module Federation remote; an ESM federation remote also receives a generated `federation.moduleIntegrity` graph. For `entryType: "module"` applications it walks the relative `entry` under `dist`, hashes every reachable JavaScript chunk, and emits `moduleIntegrity`; direct ESM entries do not require `remoteName`. It produces configuration only; it does not copy remote assets into the host or rebuild the host. Ensure that the job has the required remote build artifacts available before generating the page config.

Host deployments are not required for a compatible subapp release or a page-config-only change. Deploy the host separately only when the host itself, or a compatibility change that requires it, has changed.

### Copy-pasteable CI targets

Build and publish the host only when the host requires a release:

```bash
pnpm --filter '@camille/dev-tools...' build
camille-dev build --host --project-root .
# publish the host build output
```

Build and publish exactly one subapp, replacing `<application-id>` with its enabled catalog ID:

```bash
pnpm --filter '@camille/dev-tools...' build
camille-dev build --app <application-id> --project-root .
# publish that subapp's assets
```

After the remote assets required by the current page configuration are available to the job, generate, validate, and publish the standalone page-config artifact:

```bash
pnpm --filter '@camille/dev-tools...' build
camille-dev generate-catalog --project-root .
camille-dev check-production --project-root .
# publish dist/camille-page-config (or catalogOutputDirectory from config/camille-build.json)
```

`generate-catalog` writes the page configuration from the configured asset origin and artifact names. `check-production` validates the built production remotes before release; run it in the page-config job after the relevant remote artifacts have been restored or built.
