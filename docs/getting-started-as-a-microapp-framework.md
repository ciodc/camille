# Using Camille as a MicroApp Framework

This guide uses the runnable end-to-end demo under `apps/framework-demo` to show how Camille hosts React and Vue applications through one governed runtime.

It covers four integration shapes:

1. a complete framework subapp;
2. a subapp that bundles its own internal router;
3. one routed page extracted from a bundled-router application;
4. one asynchronously loaded router page emitted as a separate JavaScript chunk.

## 1. Run the complete demo

Install dependencies, then start the host and both standalone subapp development servers:

```bash
pnpm install
pnpm dev:framework
```

Open:

```text
http://127.0.0.1:4175/demo/users
```

The aggregate process starts:

| Process                 | Command                    | Port |
| ----------------------- | -------------------------- | ---: |
| Camille host            | `pnpm dev:framework:host`  | 4175 |
| React subapp standalone | `pnpm dev:framework:react` | 4176 |
| Vue subapp standalone   | `pnpm dev:framework:vue`   | 4177 |

The standalone servers are optional for the integrated local-package path. They let framework teams work on their applications without starting the Camille host.

The host-only command remains available:

```bash
pnpm demo:framework
```

## 2. Runtime architecture

```text
browser route
  -> Camille host router
  -> remote integrated manifest
  -> strict schema validation
  -> IntegratedModuleLoader
  -> local package or remote Module Federation entry
  -> React or Vue MicroAppModule
  -> SandboxRuntime
  -> Shadow Root target
  -> capability-scoped HostBridge
```

The host owns browser history, permissions, lifecycle, isolation, shared coordination, telemetry, and fallback rendering. A subapp owns its framework tree, page router, and local state, but mounts only into `context.target`.

## 3. Load manifests remotely

The demo does not embed its manifests in TypeScript. It fetches them over HTTP:

```text
http://127.0.0.1:4175/manifests/users.json
http://127.0.0.1:4175/manifests/operations.json
```

The source files are:

```text
apps/framework-demo/public/manifests/users.json
apps/framework-demo/public/manifests/operations.json
```

The host loads and validates them before registering either subapp:

```ts
const manifestLoader = new RemoteManifestLoader({
  allowedOrigins: [window.location.origin],
  fetcher: fetch,
  validate: validateIntegratedManifest,
  timeoutMs: 5000
});

const manifest = await manifestLoader.load(new URL("/manifests/users.json", window.location.origin).href);
```

The loading sequence is:

```text
HTTP manifest request
  -> origin allowlist
  -> JSON parsing
  -> strict integrated-manifest validation
  -> route registration
  -> MicroAppModule resolution
  -> mount
```

The framework demo inspector displays the remote source URL, entry, routes, capabilities, isolation mode, cache policy, and validation status.

## 4. Create a MicroAppModule

The React reference implementation is:

```text
apps/framework-demo-react-subapp/src/microapp.tsx
```

Its essential contract is:

```ts
export const microApp: MicroAppModule = {
  bootstrap() {
    // Runs once for the loaded module.
  },

  mount(context) {
    const root = createRoot(context.target);
    root.render(<App bridge={context.bridge} />);
    context.cleanup.add(() => root.unmount());
  },

  activate() {},
  deactivate() {},
  suspend() {},
  resume() {},
  unmount() {}
};
```

The Vue equivalent lives at:

```text
apps/framework-demo-vue-subapp/src/microapp.ts
```

and mounts with:

```ts
const app = createApp(App, { bridge: context.bridge });
app.mount(context.target);
```

Never mount an integrated subapp into `document.body`, a global `#app`, or another application's DOM.

## 5. Declare an integrated manifest

A minimal local React manifest is:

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
    { "name": "state.write", "version": "1.0" }
  ],
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "retain-runtime"
}
```

Grant only the capabilities the subapp actually uses.

## 6. Register local modules

The demo registers local adapters with `LocalModuleLoader`:

```ts
const localLoader = new LocalModuleLoader({
  "@camille/framework-demo-react-subapp/integrated": async () => (await import("@camille/framework-demo-react-subapp/integrated")).reactUsersMicroApp,

  "@camille/framework-demo-vue-subapp/integrated": async () => (await import("@camille/framework-demo-vue-subapp/integrated")).vueOperationsMicroApp
});
```

`IntegratedModuleLoader` uses the same host API for local packages and remote HTML-entry Module Federation deployments.

## 7. Use HostBridge instead of browser globals

The React Users app demonstrates:

```ts
bridge.state?.write("demo", "selectedUser", userId);
bridge.events?.publish("demo.user.selected", { userId });
bridge.telemetry?.emit("demo.user.selected", { userId });
await bridge.navigation?.go("/demo/operations");
```

The Vue Operations app demonstrates:

```ts
const userId = bridge.state?.read<string>("demo", "selectedUser");
const stop = bridge.events?.subscribe("demo.user.selected", listener);
```

The host can revoke every capability scope during unmount.

## 8. Routing ownership

Camille separates top-level routing from subapp-internal routing:

```text
Camille host router
  -> owns /sales/*
  -> mounts one subapp
  -> subapp memory router owns /users, /users/:id, /customers
```

Subapps navigate to other host routes through:

```ts
context.bridge.navigation?.go("/demo/operations");
```

Embedded route state is available through:

```ts
context.bridge.route?.current();
context.bridge.route?.subscribe(listener);
context.bridge.route?.replace({ path: "/demo/users" });
```

A subapp must not call `history.pushState` or `history.replaceState` directly.

### Routing modes

| Mode             | Use case                                                   |
| ---------------- | ---------------------------------------------------------- |
| `host`           | The subapp has no independent router                       |
| `memory`         | Recommended for React Router and Vue Router subapps        |
| `hash`           | Legacy router requiring hash navigation                    |
| `query-sync`     | Internal route state synchronized through query parameters |
| `iframe-history` | Independently served iframe application                    |

For a bundled React or Vue router, use:

```json
{
  "routing": {
    "mode": "memory",
    "basePath": "/sales",
    "sync": "path",
    "deepLink": true
  }
}
```

## 9. Register a bundled-router subapp

A bundled-router subapp keeps its own React Router or Vue Router configuration, but the router must use memory history. The Camille host owns the browser URL.

Manifest:

```json
{
  "manifestVersion": "1.0.0",
  "id": "sales-app",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entry": "@company/sales-app/integrated",
  "routes": [
    {
      "path": "/sales",
      "title": "Sales"
    }
  ],
  "routing": {
    "mode": "memory",
    "basePath": "/sales",
    "sync": "path",
    "deepLink": true
  },
  "capabilities": [
    { "name": "navigation", "version": "1.0" },
    { "name": "route.read", "version": "1.0" },
    { "name": "route.write", "version": "1.0" }
  ],
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "retain-runtime"
}
```

The host route resolver must match both the boundary and nested paths:

```ts
function matchesRoute(route: string, currentPath: string): boolean {
  return currentPath === route || currentPath.startsWith(`${route}/`);
}
```

These URLs therefore mount the same subapp:

```text
/sales
/sales/users
/sales/users/4500001001
/sales/customers
```

## 10. Register one bundled-router page

A single routed page can be exposed from a larger bundled-router application as its own `MicroAppModule`.

Use a dedicated lifecycle entry instead of exporting the complete application shell:

```text
src/
├── pages/
│   └── UserDetailPage.tsx
├── routes/
│   └── user-detail-route.tsx
└── microapps/
    └── user-detail-microapp.tsx
```

Manifest:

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
    { "name": "navigation", "version": "1.0" }
  ],
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "unmount"
}
```

The page adapter creates a memory router initialized from the host route:

```tsx
let root: Root | undefined;
let router: Router | undefined;
let stopHostRoute: (() => void) | undefined;

export const userDetailMicroApp: MicroAppModule = {
  mount(context) {
    const initialPath = context.bridge.route?.current().path ?? "/users";

    router = createMemoryRouter(
      [
        {
          path: "/users/:userId",
          element: <UserDetailPage />
        }
      ],
      {
        initialEntries: [initialPath]
      }
    );

    root = createRoot(context.target);
    root.render(<RouterProvider router={router} />);

    stopHostRoute = context.bridge.route?.subscribe(async (route) => {
      if (router?.state.location.pathname !== route.path) {
        await router?.navigate(route.path, { replace: true });
      }
    });

    context.cleanup.add(() => {
      stopHostRoute?.();
      root?.unmount();
      stopHostRoute = undefined;
      router = undefined;
      root = undefined;
    });
  },

  unmount() {
    stopHostRoute?.();
    root?.unmount();
    stopHostRoute = undefined;
    router = undefined;
    root = undefined;
  }
};
```

At `/users/4500001002`, the page can use normal router APIs:

```ts
const { userId } = useParams();
```

## 11. Register a bundled async-router page JavaScript chunk

A generated async page chunk must not be registered directly as the Camille entry.

Use this architecture:

```text
stable MicroAppModule entry
  -> creates memory router
  -> router matches host-provided path
  -> dynamic import loads generated page chunk
```

Example build output:

```text
dist/
├── microapp-entry.js
└── assets/
    └── user-detail-C8x91k.js
```

Register `microapp-entry.js`, not the hashed `user-detail-C8x91k.js` file.

### React Router async route

```tsx
let root: Root | undefined;
let router: Router | undefined;
let stopHostRoute: (() => void) | undefined;

export const userDetailMicroApp: MicroAppModule = {
  mount(context) {
    const initialPath = context.bridge.route?.current().path ?? "/users";

    router = createMemoryRouter(
      [
        {
          path: "/users/:userId",
          lazy: async () => {
            const route = await import("../routes/user-detail-route");

            return {
              Component: route.UserDetailPage,
              loader: route.userDetailLoader,
              ErrorBoundary: route.UserDetailErrorBoundary
            };
          }
        }
      ],
      {
        initialEntries: [initialPath]
      }
    );

    root = createRoot(context.target);
    root.render(<RouterProvider router={router} />);

    stopHostRoute = context.bridge.route?.subscribe(async (route) => {
      const current = router?.state.location.pathname;
      if (current !== route.path) {
        await router?.navigate(route.path, { replace: true });
      }
    });

    context.cleanup.add(() => {
      stopHostRoute?.();
      root?.unmount();
      stopHostRoute = undefined;
      router = undefined;
      root = undefined;
    });
  },

  unmount() {
    stopHostRoute?.();
    root?.unmount();
    stopHostRoute = undefined;
    router = undefined;
    root = undefined;
  }
};
```

The lazy route module can export the page, loader, and error boundary together:

```tsx
export async function userDetailLoader({ params }) {
  const response = await fetch(`/api/users/${params.userId}`);

  if (!response.ok) {
    throw new Response("User not found", {
      status: response.status
    });
  }

  return response.json();
}

export function UserDetailPage() {
  return <main>User detail</main>;
}

export function UserDetailErrorBoundary() {
  return <main>Unable to load user</main>;
}
```

### Vue Router async route

```ts
router = createRouter({
  history: createMemoryHistory(),
  routes: [
    {
      path: "/users/:userId",
      component: () => import("../pages/UserDetailPage.vue")
    }
  ]
});
```

Initialize the memory router from Camille and keep it synchronized:

```ts
const initialRoute = context.bridge.route?.current().path ?? "/users";

await router.replace(initialRoute);

const stopRoute = context.bridge.route?.subscribe(async (route) => {
  if (router.currentRoute.value.path !== route.path) {
    await router.replace(route.path);
  }
});
```

### Local registration

```ts
const localLoader = new LocalModuleLoader({
  "@company/user-app/user-detail": async () => {
    const module = await import("@company/user-app/user-detail");

    return module.userDetailMicroApp;
  }
});
```

### Why a hashed page chunk must not be registered directly

Avoid:

```json
{
  "entry": "https://cdn.example.com/assets/user-detail-C8x91k.js"
}
```

A generated chunk may:

- change its name on every build;
- depend on bundler runtime initialization;
- expect shared modules or CSS loaders;
- export only a component rather than `mount` and `unmount`;
- contain relative imports that require the original deployment base;
- be unusable without its stable parent entry.

The stable adapter owns lifecycle and delegates page loading to the bundled router.

## 12. Prevent route synchronization loops

Both host-to-subapp and subapp-to-host synchronization must compare the current route before navigating.

Without a guard, this loop can occur:

```text
host route update
  -> memory router navigate
  -> router subscription
  -> host route replace
  -> host route update
  -> repeated navigation
```

React Router guard:

```ts
if (router.state.location.pathname !== nextPath) {
  await router.navigate(nextPath, { replace: true });
}
```

Vue Router guard:

```ts
if (router.currentRoute.value.path !== nextPath) {
  await router.replace(nextPath);
}
```

For bidirectional synchronization, use an additional `syncingFromHost` flag around host-driven router changes.

## 13. Isolation modes

The runnable demo uses Shadow DOM:

```json
{
  "isolation": {
    "mode": "shadow-dom"
  }
}
```

Use light DOM only for trusted applications whose UI libraries cannot operate inside Shadow DOM:

```json
{
  "isolation": {
    "mode": "light-dom"
  }
}
```

Use iframe isolation for legacy or lower-trust code:

```json
{
  "isolation": {
    "mode": "iframe",
    "sandbox": ["allow-scripts", "allow-forms"],
    "originMode": "cross-origin"
  }
}
```

## 14. Lifecycle and cache policy

The demo uses `retain-runtime`:

```text
first visit    -> bootstrap -> mount -> activate
navigate away  -> suspend
navigate back  -> resume
host disposal  -> unmount
```

Use `unmount` for a standalone page that should be destroyed whenever the user leaves it. Use `retain-runtime` when preserving router and page state is valuable.

Other supported policies include `retain`, `retain-dom`, and `snapshot-state`.

## 15. Runtime inspection

The right-hand inspector shows:

- remote manifest source and validation state;
- application identity;
- lifecycle state;
- isolation mode;
- version;
- capabilities;
- recent telemetry.

Use it to verify:

- React becomes `active` on `/demo/users`;
- React becomes `suspended` after navigation to Operations;
- Vue becomes `active` on `/demo/operations`;
- switching back resumes the existing React instance;
- no second Shadow Root is attached to an existing host;
- the manifest was loaded before module registration.

## 16. Publish a remote async-router page

For a remote deployment, expose the stable lifecycle adapter through Module Federation:

```ts
exposes: {
  "./UserDetailMicroApp":
    "./src/microapps/user-detail-microapp.tsx"
}
```

Manifest:

```json
{
  "manifestVersion": "1.0.0",
  "id": "user-detail-page",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "react",
  "entryType": "html",
  "entry": "https://users.example.com/index.html",
  "allowedOrigins": ["https://users.example.com"],
  "integrity": {
    "algorithm": "sha384",
    "digest": "<base64-html-digest>"
  },
  "federation": {
    "remoteName": "userApp",
    "exposedModule": "./UserDetailMicroApp",
    "remoteType": "module",
    "integrity": {
      "algorithm": "sha384",
      "digest": "<base64-remote-entry-digest>"
    }
  },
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
    { "name": "route.write", "version": "1.0" }
  ],
  "isolation": {
    "mode": "shadow-dom"
  },
  "cachePolicy": "retain-runtime"
}
```

The runtime sequence becomes:

```text
remote manifest
  -> HTML entry
  -> Module Federation remote entry
  -> stable MicroAppModule adapter
  -> memory router
  -> async page JavaScript chunk
```

All lazy chunks must resolve from the remote application's deployment base URL. For Vite, configure a stable `base`:

```ts
export default defineConfig({
  base: "https://users.example.com/"
});
```

## 17. Verify the demo

```bash
pnpm typecheck:framework-demo
pnpm build:framework-demo
pnpm test:framework-demo
```

Manual acceptance flow:

1. Open `/demo/users`.
2. Confirm two remote manifests are loaded and validated.
3. Select user `4500001002`.
4. Navigate to Operations.
5. Confirm the selected user is displayed.
6. Navigate back to Users.
7. Confirm the React instance resumes without an `attachShadow` exception.
8. Inspect lifecycle and telemetry records.

For a bundled async-router page, additionally verify:

1. deep-link directly to `/users/4500001002`;
2. confirm the host mounts the correct microapp boundary;
3. confirm the memory router resolves `userId`;
4. confirm the page chunk is requested only after the route matches;
5. navigate to another user and verify no host/subapp synchronization loop occurs;
6. leave and return to verify the selected cache policy.

## 18. Production checklist

Before publishing a real application:

- validate every integrated manifest;
- use immutable versioned asset URLs;
- configure `allowedOrigins` and integrity metadata;
- expose a stable `MicroAppModule`, never a hashed page chunk;
- configure the remote bundler base URL for lazy chunks;
- use memory history for bundled routers;
- declare minimal capabilities and event/state namespaces;
- choose an explicit isolation and cache policy;
- test deep links and route parameter changes;
- prevent bidirectional route synchronization loops;
- test mount, navigation, suspend/resume, and unmount;
- enforce runtime budgets and dependency-sharing policy;
- provide host-owned authentication and API access;
- run contract, unit, build, and browser tests.
