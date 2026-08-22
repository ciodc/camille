# Migrating a Microfrontend Platform to Camille

This guide describes a framework-neutral migration from an existing microfrontend runtime to Camille. It supports independent Git repositories and does not require a monorepo: each application may continue to build and publish its own immutable assets, while the host consumes a small catalog and validated manifests.

## 1. Inventory ownership before changing code

For every registration, record the route prefix, source repository, build command, public path, lifecycle entry, permissions, shared state, global events, host DOM target, and production asset origin. Classify each dependency as host-owned, application-owned, or an explicit Camille capability. Undocumented globals and implicit router/store sharing are migration blockers, not runtime contracts.

Choose the smallest registration unit that preserves ownership:

- A complete application for an independently operated product area.
- A routed subtree when several pages share one router and release lifecycle.
- A single route page when one remote JS bundle and its CSS can mount independently.
- A declarative schema when the page is data-and-component composition and contains no arbitrary remote executable behavior.

## 2. Keep registration data lean

Use one catalog record per deployable unit. The record needs only identity, enablement, route ownership, and a manifest URL. Put framework, assets, lifecycle module, permissions, capabilities, isolation, and cache behavior in the remote manifest.

```json
{
  "id": "inventory-console",
  "enabled": true,
  "routePrefix": "/inventory",
  "manifest": "https://cdn.example.com/inventory/manifest.json"
}
```

The host validates the catalog and manifests, rejects duplicate routes, and registers routes and menus from the same source. Avoid parallel hand-maintained registration arrays.

## 3. Adapt the application boundary

Preserve standalone startup. Add an integrated build entry exporting `mount`, `unmount`, and optional activation/cache lifecycle methods. Mount only into the target Camille supplies. Use an in-memory child router and synchronize its route state through the bridge; the host remains the owner of browser history.

Replace direct imports from the host with declared capabilities:

- navigation and embedded route read/write;
- permission identifiers evaluated by the host;
- namespaced state read/write;
- events with declared topics;
- HTTP, storage, configuration, logging, telemetry, dialogs, and notifications where required.

Only request capabilities the application actually uses. Framework adapters should depend on contracts and peer framework types, not the complete host platform.

## 4. Publish assets and a manifest

Build the integrated entry and publish versioned JS/CSS assets. An HTML entry may identify a Module Federation container; a route-page registration can instead identify the page bundle and styles directly. Add integrity metadata and an explicit origin allowlist. Select `shadow-dom`, `light-dom`, or `iframe` according to CSS compatibility and trust requirements.

If a legacy application temporarily receives a host-owned dependency through a browser global, make that choice explicit in both dependency governance and the bundler output. For Webpack, use a window external rather than a default external and scan the emitted entry for unresolved `__WEBPACK_EXTERNAL_MODULE_*__` identifiers. The runtime cannot recover from a free-variable failure that occurs while the remote entry is being evaluated.

The generated manifest should derive route, permission, lifecycle, and artifact metadata from application-local configuration. Environment-specific origins and integrity digests belong in the publish step, not in source templates.

## 5. Cut over deliberately

Temporary coexistence is acceptable only when route ownership is unambiguous. Enable Camille registrations one application at a time and remove the old runtime registration for the same routes in the same release. A clean final cutover removes the old bootstrap, runtime dependency, globals, and fallback container behavior.

For each application validate:

- standalone and integrated builds complete;
- emitted remote entries contain no unresolved external-module identifiers;
- deep links resolve to the same page;
- host sidebar, breadcrumbs, and permission denial remain correct;
- host-to-child and child-to-host navigation do not loop;
- CSS and overlays stay within the selected boundary;
- mount, route switching, leave, and repeated mount release listeners and DOM;
- remote asset failures produce the host fallback;
- the original source repository is unchanged when migration uses a copied pilot snapshot.

## 6. Repository topology

In separate repositories, publish the manifest beside the application assets and promote it through environments using the deployment pipeline. The host catalog points to promoted manifest URLs. In a pilot workspace, a copied snapshot may be used to prove integration, but record its source revision and keep later migration edits separate from the copy-only checkpoint so the delta remains reviewable.

## Other framework runtimes

The same ownership mapping applies to qiankun, single-spa, Module Federation hosts, iframe portals, or custom loaders. Translate their registration, lifecycle, global state, sandbox, and routing hooks into Camille catalog, manifest, bridge, isolation, and lifecycle concepts. Do not emulate legacy globals when a narrower capability exists.
