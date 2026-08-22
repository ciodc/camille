# Migrating from qiankun to Camille

This guide maps a qiankun host and its Vue sub-applications to Camille while preserving independent repositories, host navigation, permissions, and deep links.

## Registration mapping

Replace each `registerMicroApps` item with a catalog descriptor and a validated remote manifest. Move `name` to manifest `id`, `activeRule` to explicit manifest routes, `entry` to the published HTML entry, and `container` to the Camille host slot. Do not keep both runtimes registered for the same route.

The manifest is the single source for framework, routes, permissions, requested capabilities, state namespaces, isolation, cache policy, and the lifecycle module exposed by the remote build. Environment-specific origins and integrity digests are generated during publishing.

## Lifecycle mapping

Keep the existing application factory, but expose a Camille module:

```js
export default {
  async mount({ target, bridge, cleanup }) {
    const app = createApplication({ bridge, integrated: true });
    cleanup.add(() => app.unmount());
    await app.mount(target);
  },
  async unmount() {}
};
```

The adapter mounts directly into `target`; it must not query the host document for a shared container. Register cleanup immediately so partial mount failures release listeners and DOM.

## Router mapping

The host owns browser history. Replace the child hash/history router used under `__POWERED_BY_QIANKUN__` with a memory router when `__POWERED_BY_CAMILLE__` is set. Synchronize initial, host-originated, and child-originated route state through `bridge.route`, with loop prevention and an idempotent disposer.

## Global state and props

Replace `initGlobalState`, `onGlobalStateChange`, `setGlobalState`, and arbitrary mount props with narrow contracts:

- authentication/session data: declared namespaced `state.read`;
- cross-app notifications: declared event topics;
- navigation: `navigation` or `route` capability;
- configuration and feature flags: host services;
- HTTP/storage/dialogs: corresponding governed capabilities.

Do not pass the host store, router, or service container to the remote.

## Build and assets

Remove injected-public-path logic and use an immutable remote base (`publicPath: "auto"` for Webpack Module Federation). Publish the lifecycle module, JS chunks, CSS, and HTML marker together. Camille verifies the HTML and remote entry and projects styles into the selected isolation boundary.

When a transitional build deliberately consumes a framework singleton supplied as a browser global, configure Webpack to emit a window lookup. Defining only `externals` is insufficient for a federated remote: depending on the surrounding Webpack configuration, the generated entry can contain a free variable such as `__WEBPACK_EXTERNAL_MODULE_vue_router__`, which fails before Camille can mount the module.

```js
const isCamilleRuntime = process.env.CAMILLE_RUNTIME === "true";

module.exports = {
  configureWebpack: {
    externalsType: isCamilleRuntime ? "window" : undefined,
    externals: isCamilleRuntime
      ? {
          vue: "host_vue",
          "vue-router": "host_VueRouter"
        }
      : undefined
  }
};
```

The host must install those exact globals before loading the remote entry. Treat this as an approved legacy dependency adapter and record it in dependency governance; prefer normal Module Federation sharing or application-owned dependencies for new applications. Inspect the emitted remote entry as part of build validation and reject unresolved `__WEBPACK_EXTERNAL_MODULE_*__` identifiers.

## Cutover checklist

1. Inventory active rules, route metadata, permissions, state, and globals.
2. Add standalone-safe Camille lifecycle and memory-router support.
3. Build and publish the remote; inspect browser externals and generate its integrity-bearing manifest.
4. Add one enabled catalog descriptor and validate duplicate route ownership.
5. Remove the matching qiankun registration in the same release.
6. Verify sidebar, permissions, deep links, back/forward navigation, overlays, repeated mount/unmount, and remote failure fallback.
7. After the final route moves, remove the qiankun bootstrap, package dependency, injected globals, and legacy container code.
