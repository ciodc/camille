# Camille Host Configuration Design

**Date:** 2026-07-14  
**Status:** Approved for implementation planning

## Objective

Add `@camille/host-config` as the small, framework-neutral public entry point for configuring a Camille host. A host should not need to manually construct the permission engine, capability manager, module loaders, sandbox runtime, state store, event bus, platform services, and application controller for the common case.

The package generalizes the orchestration proven by a multi-application migration without importing product-specific router, menu, storage, session, or presentation conventions into Camille core.

## Scope

The package owns:

- catalog retrieval and enabled-entry selection;
- manifest retrieval and strict validation;
- manifest and route uniqueness checks;
- controller registration;
- remote module loading and integrity verification;
- sandbox instance lifecycle and cleanup;
- permission-subject initialization and replacement;
- capability, event, state, platform-service, and diagnostic wiring;
- normalized route and menu projections for host adapters;
- deterministic destruction of all host-owned resources.

The package does not own:

- Vue Router, React Router, Angular Router, or browser framework setup;
- sidebar components, icons, localized labels, or layout structure;
- parsing an application's local-storage permission format;
- authentication, token persistence, or organization-specific session keys;
- application-specific HTTP clients or service containers;
- deployment credentials, signing keys, or environment secrets.

## Public API

The primary API is one factory:

```ts
const host = await createHostRuntime({
  catalog: {
    url: "/camille-catalog.json",
    allowedOrigins: [window.location.origin]
  },
  permissions: {
    subject: { permissions: currentPermissionCodes }
  },
  adapters: {
    router,
    menu
  },
  diagnostics: (event) => telemetry.record(event)
});
```

`createHostRuntime` returns a `CamilleHostRuntime` with:

```ts
interface CamilleHostRuntime {
  readonly status: HostRuntimeStatus;
  readonly manifests: readonly IntegratedMicroAppManifest[];
  readonly routes: readonly HostRouteProjection[];
  readonly menu: readonly HostMenuProjection[];
  mount(path: string, target: HTMLElement): Promise<void>;
  leave(path?: string): Promise<void>;
  updatePermissions(subject: PermissionSubject): Promise<void>;
  refreshCatalog(): Promise<CatalogRefreshResult>;
  destroy(): Promise<void>;
}
```

The factory accepts dependency overrides for testing and advanced integration, but normal hosts use secure defaults. Low-level Camille packages remain public for applications that require custom assembly.

## Configuration Model

`HostRuntimeConfig` contains five focused groups:

1. `catalog`: URL or an explicit catalog provider, allowed origins, timeout, channel context, signature verifier, and last-known-good policy.
2. `permissions`: initial subject and an optional subscription that supplies later subjects.
3. `adapters`: optional router, menu, state-seeding, and host-service adapters.
4. `runtime`: supported capabilities, isolation defaults, cache policy defaults, and approved dependency adapters.
5. `diagnostics`: structured diagnostic receiver and optional fallback renderer.

Configuration is data-oriented. It must not accept a complete host store, framework application instance, or arbitrary mutable service container.

## Catalog and Manifest Flow

The initial implementation accepts a lean host catalog:

```ts
interface HostCatalog {
  applications: Array<{
    id: string;
    enabled?: boolean;
    manifest: string;
  }>;
}
```

Each enabled descriptor resolves through `RemoteManifestLoader`. Descriptor identity must match the validated manifest identity. Catalog IDs, manifest IDs, and exact route paths must be unique. Every manifest origin must be in the configured allowlist.

For governed deployments, a catalog provider may use `DynamicCatalogResolver` to select signed stable, canary, tenant, or fallback channels. The host-config package consumes the resulting manifest URLs through the same validation pipeline; it does not duplicate rollout logic.

Catalog refresh is transactional. The package validates the complete candidate set before changing live registrations. Invalid candidates leave the current catalog active and emit diagnostics.

## Runtime Composition

Secure defaults compose existing Camille services:

- `PermissionEngine` for route authorization and live revocation;
- `TopicEventBus` and `NamespacedStateStore` for governed coordination;
- `CapabilityManager` and `createPlatformServices` for scoped host services;
- `RemoteManifestLoader`, `RemoteModuleLoader`, and `IntegratedModuleLoader` for delivery;
- `SandboxRuntime` for remote lifecycle and isolation;
- `createCamille` for route registration, activation, cancellation, and cleanup.

The host-config layer translates an integrated manifest only where an older low-level contract requires it. Translation is centralized, typed, and covered by compatibility checks; host applications do not maintain their own manifest projections.

## Host Adapters

### Router

The router adapter registers manifest-derived host routes and returns removers. It also exposes navigation and route-change subscription without importing a framework router package:

```ts
interface HostRouterAdapter {
  register(routes: readonly HostRouteProjection[]): void | (() => void);
  navigate(path: string, mode?: "push" | "replace"): void | Promise<void>;
  onChange?(listener: (path: string) => void): () => void;
}
```

Framework packages or application code can adapt Vue Router, React Router, Angular Router, or a custom router to this interface.

### Menu

Camille projects authorized route metadata but does not dictate visual hierarchy:

```ts
interface HostMenuProjection {
  appId: string;
  path: string;
  title: string;
  permission?: string;
  visible: boolean;
}
```

The optional menu adapter may map these records into the host's sidebar model. Icons, grouping, usering, localization, and component rendering stay in the host.

### Permissions and State

The host converts its authorization payload into a Camille `PermissionSubject` before configuration. The package never reads product-specific storage keys. Optional state seeds must name declared namespaces and keys; raw stores are rejected.

## Lifecycle and State

Host status progresses through `idle`, `loading`, `ready`, `mounting`, `mounted`, `denied`, `failed`, and `destroyed`. Operations are serialized where they affect the same route or instance.

Mounting resolves the exact registered route, checks the current permission subject, loads and caches the remote module according to policy, mounts into the supplied target, and activates the instance. Leaving delegates to the controller and sandbox cleanup. Permission replacement immediately revokes active routes that are no longer authorized.

`destroy()` is idempotent. It aborts pending loads, leaves controller routes, unmounts remaining sandbox instances, removes host routes and subscriptions, clears caches owned by this host instance, and prevents later mutations.

## Error Handling and Diagnostics

Errors use stable diagnostic codes and include stage, application, route, instance, retryability, and cause where available. The host-config layer adds catalog and configuration diagnostics to existing runtime diagnostics.

The package fails closed for:

- unapproved catalog or manifest origins;
- invalid or mismatched manifests;
- duplicate application IDs or route paths;
- undeclared permissions or unsupported capabilities;
- integrity failures and unresolved remote exports;
- unauthorized route activation;
- malformed approved legacy dependency adapters.

Permission denial is a normal host status and does not load the remote module. Other activation failures invoke the configured fallback renderer after cleanup.

## Package Boundaries

`@camille/host-config` depends on Camille contracts and the focused runtime services it composes. It has no dependency on Vue, React, Angular, a UI library, or a product host.

Framework adapters can later be published separately, for example `@camille/host-adapter-vue-router`, but they are not required for the first implementation. The first release includes typed adapter examples in documentation rather than adding framework dependencies.

## Migration Path

An existing manually assembled host migrates by:

1. converting its permission payload into `PermissionSubject`;
2. wrapping its router in `HostRouterAdapter`;
3. mapping `HostMenuProjection` into its sidebar model;
4. passing its catalog URL, allowed origins, service policies, and diagnostics to `createHostRuntime`;
5. replacing manual load/register/mount/leave/destroy orchestration with the returned host runtime;
6. retaining host-specific authentication, storage parsing, router metadata, and menu presentation locally.

This leaves the application host with thin adapters while Camille owns reusable orchestration.

## Verification Strategy

Package verification covers:

- enabled catalog selection and manifest identity matching;
- origin, schema, integrity, duplicate-ID, and duplicate-route failures;
- transactional catalog refresh;
- authorized mount and unauthorized no-load behavior;
- permission replacement and active-instance revocation;
- router registration and disposer cleanup;
- menu visibility projection;
- remote load, activation, leave, failure cleanup, and repeated destruction;
- dependency override behavior without framework packages;
- package build and public type declarations.

An integration example demonstrates a generic host adapter. Product-specific fixtures and names are excluded from Camille core.

## Acceptance Criteria

- A host can configure the normal Camille runtime through one factory call.
- A host no longer needs to instantiate Camille internal services individually.
- Catalogs and manifests are validated before route registration.
- Route authorization prevents remote loading and responds to live permission changes.
- Router and menu integration require no framework dependency in `@camille/host-config`.
- Destruction removes routes, subscriptions, pending operations, and mounted instances.
- Existing low-level packages and controller APIs remain usable.
- No product-specific name, storage key, menu icon, or router implementation enters the package.
