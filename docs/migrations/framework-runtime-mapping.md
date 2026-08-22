# Microfrontend Runtime Mapping to Camille

Use this mapping when migrating a non-qiankun host. The target architecture is the same: the host owns global navigation and policy; each remote owns its internal UI and release; communication crosses validated capabilities.

| Existing concept                                 | Camille target                                                |
| ------------------------------------------------ | ------------------------------------------------------------- |
| single-spa application/activity function         | Catalog descriptor plus manifest routes                       |
| Module Federation remote configured in host code | Manifest federation descriptor loaded through the catalog     |
| Custom script/CSS route loader                   | Single route-page manifest with explicit assets and lifecycle |
| iframe portal                                    | `iframe` isolation with origin-checked lifecycle bridge       |
| Web Component registry                           | Local or remote page module with declared route ownership     |
| Shared Redux/Vuex/event singleton                | Namespaced state and declared event topics                    |
| Host service imports                             | Versioned bridge capabilities                                 |
| Framework sandbox/style prefix                   | `shadow-dom`, `light-dom`, or `iframe` isolation              |
| Keep-alive flags                                 | Camille cache policy and optional lifecycle methods           |

## React

Create and retain one React root per mounted instance, render into the assigned target, and unmount the root during cleanup. Use a memory router for embedded paths. Avoid importing a host Redux store; bridge only the state and actions required by the page.

## Vue

Create one app instance per mount, install only application-owned plugins, and unmount it through registered cleanup. Use Vue Router memory history for integration while retaining hash/history mode for standalone execution.

## Angular

Bootstrap an application or custom-element boundary into the target, retain the returned module/application reference, and destroy it on unmount. Adapt Angular Router to an embedded URL strategy or explicit bridge route synchronization.

## Single route pages and schemas

A remote does not need to represent a full application. Register one exact route and load its bundled JS/CSS when it has an independent mount lifecycle. Prefer declarative page schema when the page is composed entirely from host-approved components, symbolic data sources, permissions, and actions; schema must not contain arbitrary executable code.

## Dependency rule

Share a dependency only when it has a stable singleton contract and can function without undocumented host initialization. Otherwise bundle it with the remote. Framework adapters should import Camille contracts plus their framework peer types, not the whole runtime stack.

For an approved legacy browser-global adapter, the bundler must emit an explicit global lookup. In Webpack builds, set `externalsType: "window"` for that build mode and verify the generated entry contains no unresolved `__WEBPACK_EXTERNAL_MODULE_*__` variables. The global name, provider, version, and fallback decision remain governed dependency metadata rather than an implicit host convention.
