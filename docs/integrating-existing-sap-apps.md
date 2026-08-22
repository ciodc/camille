# Integrating Existing SAP Frontend Applications

This guide explains how to integrate an existing SAP-facing Vue, React, or Angular application as a Camille MicroApp without rewriting the business UI into Camille's declarative schema renderer.

The migration model is the same for all three frameworks:

```text
existing SAP application
  -> preserve standalone bootstrap
  -> add a Camille lifecycle adapter
  -> expose the adapter through Module Federation
  -> publish an HTML entry
  -> declare capabilities and routes in integrated-manifest.json
  -> mount through Camille SandboxRuntime
```

Camille treats `index.html` as deployment metadata and uses Module Federation as the executable runtime contract. The existing application remains independently deployable, while the integrated adapter mounts into the `context.target` supplied by Camille.

## 1. Architecture and ownership

```text
Camille master
  layout + menu + breadcrumbs + browser history
  authentication + authorization policy
  SAP API gateway/BFF capability
  events + shared coordination state
  observability + lifecycle supervision
        |
        v
HTML-entry loader
        |
        v
Module Federation container
        |
        v
MicroAppModule
        |
        v
Shadow Root
  Vue / React / Angular SAP application
```

The master owns:

- top-level routing and browser history;
- authentication and session state;
- SAP destination and API-origin policy;
- permission checks and capability grants;
- global menu, breadcrumbs, notifications, and layout;
- lifecycle, failure fallback, telemetry, and cleanup.

The subapp owns:

- framework-local state such as Pinia, Redux, Zustand, RxJS stores, or Angular services;
- feature routes below the route boundary granted by the master;
- business components and SAP-specific workflows;
- local form, table, cache, and view state.

The subapp must not mount into `document.body`, mutate master navigation directly, read another subapp's DOM, import the master store, or embed credentials in its manifest.

## 2. Common migration steps

Use this sequence for Vue, React, and Angular:

1. Extract application creation from the standalone entrypoint.
2. Preserve a standalone `main` bootstrap.
3. Add a framework-specific `MicroAppModule` adapter.
4. Mount exclusively into `context.target`.
5. Use a memory or embedded router while integrated.
6. Delegate shell navigation to `context.bridge.navigation`.
7. Route SAP HTTP calls through `context.bridge.http` or an approved BFF.
8. Replace global events and storage with bridge capabilities.
9. Fix overlays, portals, and global CSS for Shadow DOM.
10. Expose the adapter through Module Federation.
11. Mark the federation remote in `index.html`.
12. Publish and validate `integrated-manifest.json`.

## 3. Shared Camille lifecycle contract

Every framework adapter must implement `MicroAppModule`:

```ts
import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";

export const microAppModule: MicroAppModule = {
  async mount(context: MicroAppMountContext) {
    // Create the framework application and mount into context.target.
  },

  async activate() {
    // Resume optional background work.
  },

  async deactivate() {
    // Pause optional background work.
  },

  async unmount() {
    // Destroy the framework application.
  }
};
```

Register framework disposers, event subscriptions, observers, timers, and external listeners through `context.cleanup.add(...)`. The runtime also invokes `unmount`, but cleanup registration protects against partial mount failures.

## 4. Integrating an existing SAP Vue application

### 4.1 Extract application creation

Refactor the existing entrypoint:

```ts
// src/create-sap-app.ts
import { createApp, type App as VueApp } from "vue";
import { createPinia } from "pinia";
import App from "./App.vue";
import { createSapRouter } from "./router";
import type { HostBridge } from "@camille/bridge-core";

export interface CreateSapAppOptions {
  bridge?: HostBridge;
  integrated?: boolean;
  initialPath?: string;
  basePath?: string;
}

export function createSapApp(options: CreateSapAppOptions = {}): VueApp {
  const app = createApp(App);
  const router = createSapRouter({
    integrated: options.integrated,
    initialPath: options.initialPath,
    basePath: options.basePath
  });

  app.use(createPinia());
  app.use(router);
  app.provide("camilleBridge", options.bridge);

  return app;
}
```

Keep standalone execution:

```ts
// src/main.ts
import { createSapApp } from "./create-sap-app";

createSapApp({ basePath: "/" }).mount("#app");
```

### 4.2 Use memory history while integrated

```ts
// src/router/index.ts
import { createMemoryHistory, createRouter, createWebHistory } from "vue-router";
import routes from "./routes";

export function createSapRouter(options: { integrated?: boolean; initialPath?: string; basePath?: string }) {
  const history = options.integrated ? createMemoryHistory(options.basePath ?? "/sap") : createWebHistory(options.basePath ?? "/");

  const router = createRouter({ history, routes });

  if (options.initialPath) {
    void router.replace(options.initialPath);
  }

  return router;
}
```

### 4.3 Add the Vue lifecycle adapter

```ts
// src/camille/microapp.ts
import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import type { App as VueApp } from "vue";
import { createSapApp } from "../create-sap-app";

let app: VueApp | undefined;
let currentContext: MicroAppMountContext | undefined;

const microAppModule: MicroAppModule = {
  async mount(context) {
    if (app) throw new Error("SAP Vue MicroApp is already mounted");

    currentContext = context;
    app = createSapApp({
      bridge: context.bridge,
      integrated: true,
      basePath: "/sap"
    });

    app.mount(context.target);

    context.cleanup.add(() => {
      app?.unmount();
      app = undefined;
      currentContext = undefined;
    });
  },

  async activate() {
    currentContext?.bridge.telemetry?.emit("sap.vue.activated");
  },

  async deactivate() {
    currentContext?.bridge.telemetry?.emit("sap.vue.deactivated");
  },

  async unmount() {
    app?.unmount();
    app = undefined;
    currentContext = undefined;
  }
};

export default microAppModule;
```

### 4.4 Vue-specific Shadow DOM checks

- Configure `Teleport` targets inside the MicroApp Shadow Root instead of `document.body`.
- Replace `html`, `body`, and `#app` CSS selectors with a subapp root class.
- Ensure Element Plus, SAP-themed dialogs, menus, and popovers accept a local popup container.
- Resolve icon fonts and theme assets from approved absolute CDN URLs.

## 5. Integrating an existing SAP React application

### 5.1 Extract root rendering

```tsx
// src/create-sap-react-app.tsx
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import App from "./App";
import { createSapStore } from "./state/store";
import { createSapRouter } from "./router";
import type { HostBridge } from "@camille/bridge-core";

export interface SapReactOptions {
  bridge?: HostBridge;
  integrated?: boolean;
  initialPath?: string;
}

export function mountSapReactApp(target: HTMLElement, options: SapReactOptions = {}): Root {
  const store = createSapStore({ bridge: options.bridge });
  const Router = createSapRouter({
    integrated: options.integrated,
    initialPath: options.initialPath
  });

  const root = createRoot(target);
  root.render(
    <Provider store={store}>
      <Router>
        <App bridge={options.bridge} />
      </Router>
    </Provider>
  );

  return root;
}
```

Keep standalone execution:

```tsx
// src/main.tsx
import { mountSapReactApp } from "./create-sap-react-app";

mountSapReactApp(document.getElementById("root")!);
```

### 5.2 Use an embedded router

For React Router, prefer `MemoryRouter` while integrated and `BrowserRouter` while standalone:

```tsx
import { BrowserRouter, MemoryRouter } from "react-router-dom";

export function createSapRouter(options: { integrated?: boolean; initialPath?: string }) {
  return function SapRouter(props: { children: React.ReactNode }) {
    if (options.integrated) {
      return <MemoryRouter initialEntries={[options.initialPath ?? "/"]}>{props.children}</MemoryRouter>;
    }

    return <BrowserRouter>{props.children}</BrowserRouter>;
  };
}
```

Use `bridge.navigation.go(...)` for shell-level navigation.

### 5.3 Add the React lifecycle adapter

```tsx
// src/camille/microapp.tsx
import type { Root } from "react-dom/client";
import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import { mountSapReactApp } from "../create-sap-react-app";

let root: Root | undefined;
let currentContext: MicroAppMountContext | undefined;

const microAppModule: MicroAppModule = {
  async mount(context) {
    if (root) throw new Error("SAP React MicroApp is already mounted");

    currentContext = context;
    root = mountSapReactApp(context.target, {
      bridge: context.bridge,
      integrated: true
    });

    context.cleanup.add(() => {
      root?.unmount();
      root = undefined;
      currentContext = undefined;
    });
  },

  async activate() {
    currentContext?.bridge.telemetry?.emit("sap.react.activated");
  },

  async deactivate() {
    currentContext?.bridge.telemetry?.emit("sap.react.deactivated");
  },

  async unmount() {
    root?.unmount();
    root = undefined;
    currentContext = undefined;
  }
};

export default microAppModule;
```

### 5.4 React-specific Shadow DOM checks

- Redirect React portals from `document.body` to an overlay element inside `context.shadowRoot`.
- Configure Ant Design `getPopupContainer`, MUI `Portal`, or similar APIs with a local container.
- Avoid global style resets that target `html` and `body`.
- Keep React Query, Redux, Zustand, and feature caches local unless explicit bridge coordination is required.

## 6. Integrating an existing SAP Angular application

Angular needs a dedicated bootstrap function because its normal `main.ts` bootstraps directly against the document.

### 6.1 Create an Angular bootstrap function

For a standalone Angular application:

```ts
// src/bootstrap-sap-angular.ts
import { ApplicationRef, EnvironmentInjector, createComponent } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { AppComponent } from "./app/app.component";
import { appConfig } from "./app/app.config";
import type { HostBridge } from "@camille/bridge-core";

export interface AngularSapHandle {
  destroy(): void;
}

export async function mountSapAngularApp(target: HTMLElement, bridge?: HostBridge): Promise<AngularSapHandle> {
  const application = await bootstrapApplication(AppComponent, {
    ...appConfig,
    providers: [...(appConfig.providers ?? []), { provide: "CAMILLE_HOST_BRIDGE", useValue: bridge }]
  });

  // Angular bootstrapApplication normally resolves its host from the
  // component selector. Existing applications should change the root
  // selector to an element created inside target, or use a custom
  // createComponent bootstrap for full target control.
  return {
    destroy() {
      application.destroy();
    }
  };
}
```

For reliable target control, create the application and root component explicitly:

```ts
// src/bootstrap-sap-angular.ts
import { ApplicationRef, createComponent, createEnvironmentInjector } from "@angular/core";
import { createApplication } from "@angular/platform-browser";
import { AppComponent } from "./app/app.component";
import { appConfig } from "./app/app.config";
import type { HostBridge } from "@camille/bridge-core";

export async function mountSapAngularApp(target: HTMLElement, bridge?: HostBridge) {
  const application = await createApplication({
    providers: [...(appConfig.providers ?? []), { provide: "CAMILLE_HOST_BRIDGE", useValue: bridge }]
  });

  const host = document.createElement("sap-angular-root");
  target.appendChild(host);

  const component = createComponent(AppComponent, {
    hostElement: host,
    environmentInjector: application.injector
  });

  application.attachView(component.hostView);
  component.changeDetectorRef.detectChanges();

  return {
    destroy() {
      application.detachView(component.hostView);
      component.destroy();
      application.destroy();
      host.remove();
    }
  };
}
```

Keep standalone `main.ts` as a separate adapter using the normal Angular bootstrap path.

### 6.2 Angular routing

Do not let the integrated Angular router own the browser history. Recommended options, in user:

1. Use a memory-location strategy for the embedded application.
2. Synchronize the active child route from Camille route parameters.
3. Delegate master navigation through `bridge.navigation.go(...)`.
4. Avoid `window.location`, direct `history.pushState`, and root-level redirects.

For older Angular applications where router replacement is too invasive, start with one Camille route that mounts the entire Angular feature and keep internal navigation isolated. Migrate route ownership incrementally.

### 6.3 Add the Angular lifecycle adapter

```ts
// src/camille/microapp.ts
import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import { mountSapAngularApp } from "../bootstrap-sap-angular";

let handle: { destroy(): void } | undefined;
let currentContext: MicroAppMountContext | undefined;

const microAppModule: MicroAppModule = {
  async mount(context) {
    if (handle) throw new Error("SAP Angular MicroApp is already mounted");

    currentContext = context;
    handle = await mountSapAngularApp(context.target, context.bridge);

    context.cleanup.add(() => {
      handle?.destroy();
      handle = undefined;
      currentContext = undefined;
    });
  },

  async activate() {
    currentContext?.bridge.telemetry?.emit("sap.angular.activated");
  },

  async deactivate() {
    currentContext?.bridge.telemetry?.emit("sap.angular.deactivated");
  },

  async unmount() {
    handle?.destroy();
    handle = undefined;
    currentContext = undefined;
  }
};

export default microAppModule;
```

### 6.4 Angular-specific Shadow DOM checks

- Configure Angular CDK `OverlayContainer` to append overlays inside the MicroApp Shadow Root.
- Review Material dialogs, menus, snackbars, and tooltips for overlay-container assumptions.
- Avoid global Angular styles that target `body`, `html`, or the master root.
- Validate Zone.js behavior when multiple Angular applications coexist.
- Bundle Angular inside the remote for the first migration unless host sharing has been tested thoroughly.

## 7. SAP API and authentication integration

The recommended production path is:

```text
browser
  -> Camille master authenticated session
  -> host HTTP capability or API gateway/BFF
  -> SAP destination
  -> S/4HANA, ECC, CAP, OData, or other SAP service
```

The subapp should call an approved logical endpoint:

```ts
const users = await context.bridge.http?.request("/sap-api/purchase-users", { method: "GET" });
```

The host or BFF should own:

- OAuth, SAML, IAS, or enterprise session integration;
- SAP destination selection;
- CSRF token acquisition and refresh;
- cookie forwarding policy;
- tenant, company-code, and user context;
- origin allowlisting;
- authorization and audit logging;
- timeout, retry, and correlation IDs.

Never publish SAP credentials, refresh tokens, destination secrets, or raw authentication configuration in the MicroApp manifest.

## 8. Replace browser globals with HostBridge

| Existing behavior        | Camille integration                        |
| ------------------------ | ------------------------------------------ |
| `fetch` directly to SAP  | `bridge.http.request(...)`                 |
| `window.location`        | `bridge.navigation.go(...)`                |
| `window.dispatchEvent`   | `bridge.events.publish(...)`               |
| global event bus         | declared bridge event topics               |
| `localStorage`           | `bridge.storage` or framework-local memory |
| global toast service     | `bridge.notification`                      |
| environment globals      | `bridge.config` and `bridge.featureFlags`  |
| direct console telemetry | `bridge.telemetry` and `bridge.logger`     |

Only request capabilities that the application actually uses.

## 9. Module Federation publishing

Expose only the Camille lifecycle adapter, not an internal page component.

Conceptual configuration:

```ts
new ModuleFederationPlugin({
  name: "sapProcurement",
  filename: "remoteEntry.js",
  exposes: {
    "./microapp": "./src/camille/microapp"
  }
});
```

Vite-based Vue and React applications may use a compatible Vite federation plugin. Angular webpack-based builds may use Angular Architects Module Federation or a direct webpack configuration. Regardless of build tooling, Camille consumes the standard container protocol:

```text
container.init(shareScope)
container.get("./microapp")
factory()
```

For the first migration, prefer bundling the framework runtime into the remote. Share Vue, React, Angular, routers, or state libraries only after version and singleton compatibility has been tested.

## 10. HTML entry

Publish one marked federation remote:

```html
<!doctype html>
<html lang="en">
  <head>
    <base href="/sap-procurement/1.0.0/" />
    <link rel="stylesheet" href="assets/app.css" />
    <script src="assets/remoteEntry.js" data-camille-federation="sapProcurement" integrity="sha384-<base64 digest>" crossorigin="anonymous"></script>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="assets/standalone-main.js"></script>
  </body>
</html>
```

A direct browser visit may execute the standalone entry. Camille ignores body markup and unmarked scripts, discovers the marked remote, and mounts the exposed lifecycle adapter into its own target.

## 11. Integrated manifest example

```json
{
  "manifestVersion": "1.0.0",
  "id": "sap-procurement",
  "version": "1.0.0",
  "runtimeRange": ">=1.0.0 <2.0.0",
  "framework": "vue",
  "entryType": "html",
  "entry": "https://cdn.example.com/sap-procurement/1.0.0/index.html",
  "federation": {
    "remoteName": "sapProcurement",
    "exposedModule": "./microapp",
    "remoteType": "script",
    "shareScope": "default",
    "integrity": {
      "algorithm": "sha384",
      "digest": "<remoteEntry base64 digest>"
    }
  },
  "routes": [
    {
      "path": "/sap/purchase-users",
      "title": "Purchase Users",
      "permission": "sap.purchase-user.read"
    }
  ],
  "capabilities": [
    { "name": "navigation", "version": "1.0" },
    { "name": "http", "version": "1.0" },
    { "name": "events.publish", "version": "1.0" },
    { "name": "storage", "version": "1.0" },
    { "name": "notification", "version": "1.0" }
  ],
  "events": {
    "publish": [
      {
        "topic": "sap.purchase-user.selected",
        "version": "1.0",
        "payloadSchema": {
          "type": "object",
          "required": ["purchaseUserId"],
          "properties": {
            "purchaseUserId": { "type": "string" }
          }
        }
      }
    ]
  },
  "services": ["sap-s4hana-api"],
  "permissions": ["sap.purchase-user.read"],
  "allowedOrigins": ["https://cdn.example.com"],
  "integrity": {
    "algorithm": "sha384",
    "digest": "<index.html base64 digest>"
  },
  "cachePolicy": "retain"
}
```

Set `framework` to `react` or `other` for React and Angular applications respectively. The runtime contract is identical.

## 12. Testing checklist

### Standalone compatibility

- The application still starts from its original standalone URL.
- Deep links and static assets resolve correctly.
- SAP authentication and API access work through the standalone gateway path.

### Integrated lifecycle

- Mount creates exactly one framework application.
- Repeated mount attempts fail clearly.
- Deactivate pauses optional polling, subscriptions, and background work.
- Unmount destroys the application and removes overlays, styles, listeners, and timers.
- Remount after unmount succeeds.

### Routing

- Browser history remains owned by Camille.
- Internal feature routing does not overwrite the master route.
- Shell navigation uses `bridge.navigation`.
- Permission denial happens before application activation.

### Shadow DOM

- Dialogs, menus, tooltips, and popovers render in the MicroApp Shadow Root.
- No CSS leaks into the master or another subapp.
- Font and asset URLs resolve from allowed origins.
- Focus management and accessibility labels still work.

### SAP boundaries

- SAP API calls use the approved host capability or BFF.
- CSRF and authentication state are not stored in the manifest.
- Capability and permission denials fail closed.
- Audit events contain app ID, user context, operation, and correlation ID.

### Supply chain

- `index.html` and `remoteEntry.js` integrity values are current.
- Every resource origin is declared in `allowedOrigins`.
- The federation remote exposes a valid `MicroAppModule`.
- Framework dependency sharing has been tested or disabled.

## 13. Migration strategy by application age

| Application condition                     | Recommended first step                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------- |
| Modern Vue or React SPA                   | Add lifecycle adapter and memory router directly                       |
| Modern Angular standalone app             | Add explicit `createApplication` bootstrap                             |
| Older Angular NgModule app                | Wrap existing platform bootstrap, then migrate target control          |
| Router tightly coupled to browser history | Integrate as one Camille route first                                   |
| Heavy global CSS or portals               | Fix Shadow DOM compatibility before route decomposition                |
| Legacy SAP UI5/OpenUI5 app                | Build a UI5-specific `MicroAppModule`, not a Vue/React/Angular adapter |
| Untrusted or unsupported legacy app       | Use iframe isolation instead of in-process Module Federation           |

## 14. Completion criteria

The migration is complete when:

- standalone and Camille-integrated modes are both supported;
- the subapp mounts only into `context.target`;
- top-level navigation, authentication, permissions, and SAP destinations are host-owned;
- bridge capabilities replace cross-application globals;
- overlays and styles remain inside the assigned Shadow Root;
- HTML and federation entries are integrity-verified and origin-allowlisted;
- lifecycle, route, authentication, and failure-path tests pass.
