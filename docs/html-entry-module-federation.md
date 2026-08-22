# HTML Entry + Module Federation Runtime

Camille supports remote MicroApps whose deployment unit is an HTML document while their executable integration contract is a Module Federation container.

```text
integrated-manifest.json
        |
        v
fetch and verify index.html
        |
        +-- resolve <base>
        +-- collect stylesheets and module preloads
        +-- discover data-camille-federation remoteEntry
        |
        v
verify remoteEntry integrity and origin
        |
        v
load Module Federation container
        |
        +-- container.init(shareScope)
        +-- container.get(exposedModule)
        +-- factory()
        |
        v
MicroAppModule
        |
        v
SandboxRuntime -> Shadow Root + capability-scoped HostBridge
```

The HTML is treated as deployment metadata. Camille does not execute arbitrary scripts from the document and does not insert its body into the master page. Only the explicitly marked Module Federation remote is loaded.

## Integrated manifest

Set `entryType` to `html`. The existing `entry` field becomes the independently deployable HTML URL.

```json
{
  "manifestVersion": "1.0.0",
  "id": "users",
  "version": "1.2.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entry": "https://cdn.example.com/users/1.2.0/index.html",
  "entryType": "html",
  "federation": {
    "remoteName": "users",
    "exposedModule": "./microapp",
    "remoteType": "script",
    "shareScope": "default",
    "integrity": {
      "algorithm": "sha384",
      "digest": "<base64 remoteEntry digest>"
    }
  },
  "routes": [{ "path": "/users", "title": "Users", "permission": "user.read" }],
  "capabilities": [{ "name": "navigation", "version": "1.0" }],
  "permissions": ["user.read"],
  "allowedOrigins": ["https://cdn.example.com"],
  "integrity": {
    "algorithm": "sha384",
    "digest": "<base64 index.html digest>"
  },
  "cachePolicy": "retain"
}
```

`federation.remoteEntry` is optional. When omitted, Camille discovers the remote from the HTML entry. When both the manifest and HTML declare it, the resolved URLs must match.

## HTML publishing contract

Mark exactly one script as the federation remote:

```html
<!doctype html>
<html lang="en">
  <head>
    <base href="/users/1.2.0/" />
    <link rel="stylesheet" href="assets/users.css" integrity="sha384-<base64 digest>" crossorigin="anonymous" />
    <link rel="modulepreload" href="assets/users-vendor.js" />
    <script src="assets/remoteEntry.js" data-camille-federation="users" integrity="sha384-<base64 digest>" crossorigin="anonymous"></script>
  </head>
  <body>
    <div id="app"></div>
  </body>
</html>
```

For an ESM container, publish:

```html
<script type="module" src="assets/remoteEntry.js" data-camille-federation="users" integrity="sha384-<base64 digest>" crossorigin="anonymous"></script>
```

The value of `data-camille-federation` must match `federation.remoteName`. A document containing more than one marked remote is rejected.

## Remote export contract

Expose a module that returns either a default export or a named `microAppModule` implementing `MicroAppModule`:

```ts
import type { MicroAppModule } from "@camille/bridge-core";

const microAppModule: MicroAppModule = {
  async mount(context) {
    // Mount only into context.target.
    // Use context.bridge for host capabilities.
  },
  async unmount() {
    // Perform framework-specific teardown.
  }
};

export default microAppModule;
```

Webpack configuration example:

```ts
new ModuleFederationPlugin({
  name: "users",
  filename: "remoteEntry.js",
  exposes: {
    "./microapp": "./src/microapp"
  }
});
```

The runtime uses the standard container `init` and `get` protocol. The host provides the named share scope when a webpack sharing runtime exists; otherwise it initializes the container with an empty scope. Remotes that require shared React or Vue instances must ensure the host provides a compatible share scope or bundle those dependencies inside the remote.

When `remoteType` is `module`, production catalog generation walks the ESM container graph and emits `federation.moduleIntegrity`. The loader verifies that graph, installs it in Camille's enforced shim-mode ESM runtime, and imports the container from its original URL so relative chunks retain the correct base. Classic `script` containers continue to load their remote entry through a script element with native `integrity`.

## Existing enterprise and SAP applications

An existing application does not need to adopt Camille's declarative schema renderer. It can preserve its current standalone entrypoint and expose a thin lifecycle adapter that:

- mounts Vue, React, or Angular into `context.target`;
- uses an embedded or memory router while integrated;
- delegates shell navigation, HTTP, events, storage, notifications, and configuration through `context.bridge`;
- redirects portals and overlays into the assigned Shadow Root;
- destroys the framework application during `unmount`.

For complete Vue, React, and Angular examples, SAP authentication and API boundaries, Module Federation publishing, manifest configuration, Shadow DOM guidance, and migration checklists, see [Integrating Existing SAP Frontend Applications](integrating-existing-sap-apps.md).

## Security and failure behavior

The loader fails closed when:

- the HTML, base URL, stylesheet, preload, or remote entry resolves outside `allowedOrigins`;
- HTML or remote-entry integrity verification fails;
- an ESM federation container imports an undeclared, computed, unreachable, or disallowed module;
- the response is not `text/html`;
- HTML exceeds the configured size limit;
- the HTML and manifest disagree about the remote name or URL;
- no marked remote or integrity metadata exists;
- runtime or capability versions are incompatible;
- the exposed module does not implement `mount` and `unmount`.

Fetched HTML is never evaluated. Unmarked scripts, inline scripts, document event handlers, and document body markup are ignored. Stylesheets are projected into the MicroApp Shadow Root and removed during unmount.

## Host usage

`IntegratedModuleLoader` dispatches package specifiers to `LocalModuleLoader` and absolute HTTPS or HTML entries to `RemoteModuleLoader`:

```ts
const loader = new IntegratedModuleLoader(localModules, remoteModules);
const module = await loader.load(validatedManifest);
```

The master shell already uses this dispatcher. Existing local React and Vue examples therefore continue to work without manifest changes, while a validated remote manifest activates the HTML-entry federation path automatically.
