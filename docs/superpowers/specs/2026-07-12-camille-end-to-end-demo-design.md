# Camille End-to-End MicroApp Framework Demo Design

## Purpose

Build a runnable onboarding demo that shows Camille operating as a complete microapp framework rather than only as a module loader or schema renderer.

The demo must teach the full runtime model:

```text
Camille host
  -> validate integrated manifests
  -> resolve local or remote MicroAppModule
  -> create isolation boundary
  -> create instance-scoped HostBridge
  -> mount framework application
  -> activate/deactivate through host routing
  -> coordinate events, state, notifications, and embedded routes
  -> expose runtime state through Camille DevTools
```

The demo is educational but must use Camille's production contracts rather than bypassing them with demo-only shortcuts.

## Goals

1. Provide one command that starts the entire demo.
2. Demonstrate one Camille host managing multiple framework applications.
3. Show both local-package and remote-style loading paths.
4. Demonstrate host-owned routing, permissions, lifecycle, capabilities, isolation, and observability.
5. Give developers a copyable reference for creating a new host and adding a new subapp.
6. Keep the demo smaller and easier to understand than the production master application.

## Non-goals

The demo will not:

- replace the existing React, Vue, SAP, or schema-rendering examples;
- implement a production catalog service;
- require external SAP systems or credentials;
- introduce Angular into the runnable demo;
- demonstrate hostile third-party execution beyond the documented iframe contract;
- duplicate every Camille governance feature in the visible UI.

Angular remains documented through the existing integration guide. The runnable onboarding demo uses React and Vue because the repository already contains both runtimes and dependencies.

## Recommended approach

Create a dedicated workspace application:

```text
apps/framework-demo/
```

The demo contains one lightweight React host and two subapps:

```text
apps/framework-demo/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── src/
│   ├── main.tsx
│   ├── app.tsx
│   ├── demo-host.ts
│   ├── demo-router.ts
│   ├── demo-runtime.ts
│   ├── manifests.ts
│   ├── inspector-panel.tsx
│   └── styles.css
└── README.md

apps/framework-demo-react-subapp/
├── package.json
├── src/
│   ├── app.tsx
│   └── microapp.tsx
└── integrated-manifest.json

apps/framework-demo-vue-subapp/
├── package.json
├── src/
│   ├── App.vue
│   └── microapp.ts
└── integrated-manifest.json
```

The host is intentionally separate from `apps/master`. This keeps onboarding code focused and prevents the production shell's Ant Design Pro layout, policy configuration, and operational concerns from obscuring the framework fundamentals.

## Architecture

### Host responsibilities

The framework demo host owns:

- top-level layout and navigation;
- browser history;
- manifest registration;
- permission checks;
- `CapabilityManager` construction;
- shared event bus and state store;
- `SandboxRuntime`;
- module loading;
- lifecycle transitions;
- fallback UI;
- runtime inspection.

The host does not expose its router, React root, or state store directly to subapps.

### Subapp responsibilities

Each subapp owns:

- framework bootstrap;
- framework-local state;
- rendering inside `context.target`;
- cleanup during `unmount`;
- optional activation/deactivation behavior;
- use of declared `HostBridge` capabilities.

Each subapp exports a `MicroAppModule`.

## Demo composition

### React subapp: Users

Route:

```text
/demo/users
```

Capabilities:

```text
navigation
events.publish
state.read
state.write
notification
telemetry.emit
route.read
route.write
```

Visible behaviors:

- displays a small user list;
- publishes `demo.user.selected`;
- writes the selected user ID into host-scoped state;
- navigates to the Vue subapp through `bridge.navigation`;
- displays current embedded route state;
- emits a telemetry event when an user is selected.

### Vue subapp: Operations

Route:

```text
/demo/operations
```

Capabilities:

```text
navigation
events.subscribe
state.read
notification
telemetry.emit
route.read
```

Visible behaviors:

- displays a compact operations dashboard;
- subscribes to `demo.user.selected`;
- reads the selected user ID from host-scoped state;
- shows a host notification when the selected user changes;
- navigates back to the React subapp through `bridge.navigation`;
- displays current embedded route state.

## Loading model

The React subapp demonstrates the local package path:

```text
IntegratedModuleLoader
  -> LocalModuleLoader
  -> local package adapter
```

The Vue subapp demonstrates the remote-style contract without requiring a separately deployed CDN for local onboarding:

```text
IntegratedModuleLoader
  -> LocalModuleLoader during development
  -> same integrated manifest shape used by remote deployment
```

The documentation must show how to replace the Vue development entry with an HTML-entry Module Federation URL for production.

The demo must not fake remote security behavior by using an HTTP URL without integrity metadata.

## Manifest design

Both subapps use valid `IntegratedMicroAppManifest` objects.

Example React manifest:

```json
{
  "manifestVersion": "1.0.0",
  "id": "framework-demo-users",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entry": "@camille/framework-demo-react-subapp/integrated",
  "routes": [
    {
      "path": "/demo/users",
      "title": "Users"
    }
  ],
  "capabilities": [
    { "name": "navigation", "version": "1.0" },
    { "name": "events.publish", "version": "1.0" },
    { "name": "state.read", "version": "1.0" },
    { "name": "state.write", "version": "1.0" },
    { "name": "notification", "version": "1.0" },
    { "name": "telemetry.emit", "version": "1.0" },
    { "name": "route.read", "version": "1.0" },
    { "name": "route.write", "version": "1.0" }
  ],
  "events": {
    "publish": [
      {
        "topic": "demo.user.selected",
        "version": "1.0",
        "payloadSchema": {
          "type": "object",
          "required": ["userId"],
          "properties": {
            "userId": { "type": "string" }
          }
        }
      }
    ]
  },
  "state": {
    "read": ["demo"],
    "write": ["demo"]
  },
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "retain-runtime"
}
```

The Vue manifest uses the same state namespace, subscribes to `demo.user.selected`, uses Shadow DOM, and uses `retain-runtime`.

## Host runtime construction

The demo host must build the runtime explicitly so users can see each Camille component:

```ts
const eventBus = new TopicEventBus(...);
const stateStore = new NamespacedStateStore();
const capabilityManager = new CapabilityManager(...);
const sandboxRuntime = new SandboxRuntime(...);
const moduleLoader = new IntegratedModuleLoader(...);
const kernel = new DemoKernel(...);
```

The demo must not hide these behind a large convenience factory. The purpose is to teach how Camille is assembled.

Small helper functions are acceptable for:

- converting integrated manifests into runtime manifests;
- validating event payloads;
- creating the embedded route capability;
- formatting inspector records.

## Routing

The host owns browser history.

The route flow is:

```text
browser location
  -> demo router
  -> resolve registered manifest route
  -> mount instance if absent
  -> activate target instance
  -> deactivate previous instance
  -> update history
  -> publish embedded route state
```

Subapps may request navigation only through:

```ts
context.bridge.navigation?.go(path);
```

Subapps may inspect or replace embedded route state only through:

```ts
context.bridge.route;
```

They must not mutate `window.history` directly.

## Lifecycle behavior

The demo must visibly exercise:

- `bootstrap` once per module;
- `mount` once per runtime instance;
- `activate` when navigating to a subapp;
- `deactivate` when navigating away;
- `suspend`/`resume` when `retain-runtime` is used;
- `unmount` during host disposal.

The inspector panel must display the current lifecycle state for each instance.

## Isolation

Both runnable subapps use:

```text
shadow-dom
```

The guide must include a short section showing how to switch a manifest to:

```text
light-dom
iframe
```

The iframe example remains documentation-only because it requires an independently served child document and message protocol.

## HostBridge demonstration

The demo must show these capabilities through visible interactions:

| Capability         | Demonstration                      |
| ------------------ | ---------------------------------- |
| `navigation`       | Move between Users and Operations |
| `events.publish`   | Users publishes selected user    |
| `events.subscribe` | Operations receives selected user |
| `state.read/write` | Shared selected user state        |
| `notification`     | Host notification on user change  |
| `telemetry.emit`   | Inspector/log records user action  |
| `route.read/write` | Embedded route display and update  |

Capabilities must be granted by manifest and omitted when not required.

## Inspector panel

The host includes a small development panel showing:

- app ID;
- instance ID;
- framework;
- version;
- route;
- lifecycle state;
- isolation mode;
- granted capabilities;
- last telemetry event;
- last failure.

The panel reads from Camille's `RuntimeInspector` and host telemetry records. It must not inspect framework internals.

## Error handling

The demo must include a master-owned fallback area.

Failures are normalized into:

```text
manifest validation failure
module load failure
mount failure
capability denial
route not found
runtime budget violation
```

A failure in one subapp must not destroy the host or the other registered subapp.

## Developer commands

Add root commands:

```json
{
  "demo:framework": "pnpm --filter @camille/framework-demo dev",
  "build:framework-demo": "pnpm --filter @camille/framework-demo... build",
  "test:framework-demo": "pnpm --filter @camille/framework-demo... test"
}
```

The framework demo runs on a dedicated port:

```text
4175
```

## Documentation

Create:

```text
docs/getting-started-as-a-microapp-framework.md
```

The guide must cover:

1. Camille's host/subapp ownership model.
2. Repository installation and demo command.
3. Anatomy of the demo host.
4. Creating a `MicroAppModule`.
5. Creating an integrated manifest.
6. Registering a local subapp.
7. Publishing a remote HTML-entry Module Federation subapp.
8. Declaring and using `HostBridge` capabilities.
9. Routing and embedded route ownership.
10. Isolation mode selection.
11. Lifecycle and cache policies.
12. Runtime inspection and debugging.
13. Testing a host and subapp.
14. Production deployment checklist.

The guide must use code copied from the runnable demo rather than disconnected pseudocode.

Add links from:

```text
README.md
docs/developer-guide.md
docs/html-entry-module-federation.md
```

## Testing strategy

### Unit tests

Test:

- manifest conversion;
- route resolution;
- capability grants;
- event payload validation;
- lifecycle transitions;
- selected-user event/state flow;
- inspector updates;
- failure isolation.

### Browser test

Add one Playwright scenario:

```text
start on /demo/users
  -> select an user
  -> navigate to /demo/operations
  -> verify selected user is visible
  -> navigate back
  -> verify Users instance was resumed rather than remounted
```

### Build verification

Run:

```bash
pnpm install --frozen-lockfile
pnpm --filter @camille/framework-demo... typecheck
pnpm --filter @camille/framework-demo... test
pnpm --filter @camille/framework-demo... build
pnpm test:e2e
```

## Acceptance criteria

The design is complete when:

1. `pnpm demo:framework` starts the host on port 4175.
2. Users and Operations are visible as separate Camille-managed subapps.
3. Navigation is host-owned.
4. Event and state communication works through `HostBridge` only.
5. Both subapps mount into isolated targets.
6. Lifecycle state is visible in the inspector.
7. Navigating away and back demonstrates retained runtime behavior.
8. A failed subapp renders a host-owned fallback without crashing the other app.
9. The guide is sufficient for a developer to add a third subapp without reading Camille internals.
10. Existing demos and production master behavior remain unchanged.

## Design decision summary

Use one dedicated onboarding host with one React and one Vue subapp. Keep the demo local and reproducible, but use the same manifests, lifecycle contracts, capabilities, routing ownership, isolation, and inspection services required in production. Document the exact step from local package loading to remote HTML-entry Module Federation deployment.
