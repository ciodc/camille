# Camille Route-Page MicroApp Architecture

## 1. Purpose

This document defines the architecture for registering a complete application, a routed subtree, or one asynchronously bundled router page as a Camille MicroApp.

The architecture preserves a strict ownership boundary:

```text
Camille host
  owns browser history, route registration, manifests, lifecycle,
  capabilities, isolation, observability, security, and failure handling

MicroApp
  owns framework rendering, internal router implementation,
  route-level code splitting, page state, and framework cleanup
```

A MicroApp may bundle React Router, Vue Router, or another client router. It must not independently own global browser history when embedded in the host.

## 2. System architecture

```text
Remote catalog or manifest URL
            |
            v
+-----------------------------+
| RemoteManifestLoader        |
| - origin allowlist          |
| - bounded fetch             |
| - JSON parsing              |
| - strict schema validation  |
+-----------------------------+
            |
            v
Validated IntegratedMicroAppManifest
            |
            +------------------------------+
            |                              |
            v                              v
+----------------------+        +--------------------------+
| LocalModuleLoader    |        | RemoteModuleLoader       |
| workspace/package    |        | HTML entry or remote ESM |
+----------------------+        +--------------------------+
            |                              |
            +---------------+--------------+
                            v
                 IntegratedModuleLoader
                            |
                            v
                    MicroAppModule
                            |
                            v
+----------------------------------------------------------+
| SandboxRuntime                                           |
| - instance identity                                      |
| - lifecycle state machine                                |
| - capability-scoped HostBridge                           |
| - Shadow DOM, light DOM, or iframe host                  |
| - cleanup registry                                       |
| - runtime inspector and telemetry                        |
+----------------------------------------------------------+
                            |
                            v
              Framework adapter and internal router
                            |
                            v
                 Async route-page JavaScript chunk
```

## 3. Registration units

Camille supports three registration granularities.

### 3.1 Complete application

The manifest route is a route boundary such as `/sales` and the subapp owns a router subtree:

```text
/sales
/sales/users
/sales/users/:userId
/sales/customers
```

The host mounts one runtime for the route boundary. The internal memory router resolves the nested pages.

### 3.2 Routed subtree

A domain-specific subtree can be registered independently:

```text
/users
/users/:userId
/users/:userId/edit
/users/:userId/history
```

This is useful when a large application is decomposed by route domain rather than by deployment repository.

### 3.3 Single async router page

A single route may be exposed from a larger application:

```text
/users/:userId
```

The stable `MicroAppModule` entry creates the router and dynamically imports the page module. The generated page chunk remains an implementation detail.

```text
stable MicroAppModule entry
  -> create memory router
  -> match /users/:userId
  -> import("./pages/UserDetailPage")
  -> browser fetches hashed async chunk
```

Never register the hashed chunk as the manifest entry.

## 4. Manifest architecture

A routed-page manifest declares the host route boundary and the embedded-router contract:

```json
{
  "manifestVersion": "1.0.0",
  "id": "user-detail-page",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entry": "@company/user-app/user-detail-microapp",
  "routes": [
    {
      "path": "/users/:userId",
      "title": "User Detail"
    }
  ],
  "routing": {
    "mode": "memory",
    "basePath": "/users",
    "sync": "path",
    "deepLink": true
  },
  "capabilities": [
    { "name": "route.read", "version": "1.0" },
    { "name": "route.write", "version": "1.0" },
    { "name": "navigation", "version": "1.0" },
    { "name": "telemetry.emit", "version": "1.0" }
  ],
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "unmount"
}
```

The host does not trust the manifest until `validateIntegratedManifest` succeeds.

## 5. Routing ownership

### 5.1 Host router

The host owns:

- browser `history`;
- deep-link entry;
- route-to-manifest resolution;
- route boundary matching;
- cross-MicroApp navigation;
- mount, suspend, resume, and unmount decisions.

For route subtrees, route matching is prefix based:

```ts
currentPath === route || currentPath.startsWith(`${route}/`);
```

For parameterized page routes, the production host should use a path-pattern matcher rather than string equality.

### 5.2 Embedded router

The subapp owns:

- internal route definitions;
- loaders and actions;
- page-level guards;
- nested layouts;
- route-level lazy imports;
- framework-specific router state.

The embedded router should use memory history:

```text
React Router -> createMemoryRouter
Vue Router  -> createMemoryHistory
```

It must not use `BrowserRouter`, `createBrowserRouter`, or `createWebHistory` inside the embedded runtime.

## 6. Bidirectional route synchronization

The host exposes the route capability:

```ts
bridge.route.current();
bridge.route.subscribe(listener);
bridge.route.replace(route);
```

### Host to subapp

```text
browser navigation
  -> host resolves route
  -> host activates matching MicroApp
  -> route capability publishes EmbeddedRouteState
  -> internal memory router navigates with replace
```

### Subapp to host

```text
internal router navigation
  -> router subscription observes stable location
  -> MicroApp maps internal path to host path
  -> bridge.route.replace(...)
  -> host updates browser history
```

Both sides must compare the current location before writing. This prevents recursive synchronization loops.

```text
host update -> child navigate -> host replace -> child navigate -> ...
```

## 7. Async page loading

The lifecycle entry must be stable and independently addressable:

```text
microapp-entry.js
```

The route page may be split into generated chunks:

```text
assets/user-detail-C8x91k.js
assets/user-detail-vendor-A92dd.js
```

React Router example:

```ts
{
  path: "/users/:userId",
  lazy: () => import("../routes/user-detail-route")
}
```

Vue Router example:

```ts
{
  path: "/users/:userId",
  component: () => import("../pages/UserDetailPage.vue")
}
```

The remote asset base must ensure those imports resolve against the remote deployment, not the Camille host origin.

## 8. Local registration path

```text
validated manifest
  -> IntegratedModuleLoader
  -> LocalModuleLoader
  -> dynamic package import
  -> exported MicroAppModule
```

```ts
const localLoader = new LocalModuleLoader({
  "@company/user-app/user-detail-microapp": async () => {
    const module = await import("@company/user-app/user-detail-microapp");
    return module.userDetailMicroApp;
  }
});
```

The package export must point to the lifecycle adapter, not directly to the route component.

## 9. Remote Module Federation path

```text
remote manifest
  -> validate origin and schema
  -> fetch and verify HTML entry
  -> resolve marked federation remote
  -> verify remoteEntry integrity
  -> initialize federation container
  -> get exposed MicroAppModule
  -> mount embedded router
  -> load async route chunk
```

The remote manifest exposes a stable lifecycle module:

```json
{
  "entryType": "html",
  "entry": "https://users.example.com/index.html",
  "allowedOrigins": ["https://users.example.com"],
  "integrity": {
    "algorithm": "sha384",
    "digest": "<html-digest>"
  },
  "federation": {
    "remoteName": "userApp",
    "exposedModule": "./UserDetailMicroApp",
    "remoteType": "module",
    "integrity": {
      "algorithm": "sha384",
      "digest": "<remote-entry-digest>"
    }
  }
}
```

The exposed module owns lifecycle and router creation. It may lazily load additional chunks after mounting.

## 10. Lifecycle architecture

```text
load module
  -> bootstrap
  -> mount
  -> activate

navigate away
  -> deactivate, suspend, snapshot, or unmount

navigate back
  -> activate, resume, restore, or remount
```

Recommended policies:

| Registration type         | Default policy                |
| ------------------------- | ----------------------------- |
| Complete application      | `retain-runtime`              |
| Routed subtree            | `retain-runtime` or `unmount` |
| Single detail page        | `unmount`                     |
| Expensive analytical page | `snapshot-state`              |

Every router subscription, framework root, timer, listener, and external resource must be registered with `context.cleanup` or released by `unmount`.

## 11. Isolation architecture

### Shadow DOM

Recommended for trusted modern applications. It isolates CSS and DOM but does not isolate hostile JavaScript.

### Light DOM

Use only when a trusted UI library cannot operate correctly through Shadow DOM. CSS governance becomes the application team's responsibility.

### Iframe

Use for lower-trust or legacy applications. The iframe owns its own browser context and may use iframe-history routing through the origin-checked bridge protocol.

## 12. Capability boundary

A routed page receives only declared capabilities. It must not import host stores, host routers, host React contexts, or global service singletons.

Typical page capabilities are:

```text
route.read
route.write
navigation
telemetry.emit
state.read
state.write
events.publish
events.subscribe
notification
http
```

Capabilities are instance scoped and revoked during teardown.

## 13. Failure boundaries

Failures are contained at the registration unit:

- manifest fetch failure prevents registration;
- schema failure prevents module resolution;
- integrity failure prevents remote execution;
- module load failure renders host fallback UI;
- async page chunk failure is handled by the internal router error boundary;
- lifecycle failure updates runtime health and inspector records;
- one failed MicroApp must not corrupt another mounted instance.

A single async route page should define a route-level error boundary so chunk, loader, and rendering failures remain local to that page.

## 14. Observability

The host records:

- manifest source and validation result;
- resolved entry type;
- application and instance identity;
- lifecycle state;
- route boundary and embedded route;
- isolation mode;
- capability grants;
- module and route-page load failures;
- lifecycle timing;
- active cleanup resources.

The internal router may emit page-level telemetry through `bridge.telemetry` but does not write directly to the host telemetry implementation.

## 15. Deployment requirements

A remote routed-page deployment must provide:

- immutable versioned URLs;
- stable HTML and federation lifecycle entry;
- correct bundler public base for lazy chunks;
- allowed-origin coverage for HTML, remote entry, CSS, preload, and lazy chunks;
- integrity metadata for governed entry resources;
- CORS headers where cross-origin module loading requires them;
- fallback behavior for stale manifests and failed chunks;
- compatibility declarations for capabilities and shared dependencies.

## 16. Architecture invariants

1. The host owns global browser history.
2. The manifest is validated before registration.
3. The registered entry is a `MicroAppModule`, not a page component or hashed chunk.
4. Internal routers use memory routing unless isolated by iframe.
5. Route synchronization is explicit and loop guarded.
6. Async chunks resolve from the subapp deployment base.
7. Lifecycle cleanup is mandatory.
8. Capability access is declared and revocable.
9. Isolation mode is explicit.
10. Failures remain local to the registration unit.
