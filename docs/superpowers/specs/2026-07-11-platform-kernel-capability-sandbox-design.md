# Camille Platform Kernel and Capability Sandbox Design

## Goal

Evolve Camille into a platform-kernel architecture where the master application owns platform concerns and trusted internal sub-apps own business UI only. Sub-app UI is isolated with Shadow DOM, while cross-app events and state flow through typed, capability-scoped host services.

## Ownership Boundaries

The master application exclusively owns:

- global layout, menus, breadcrumbs, and navigation rendering;
- routing and browser-history integration;
- authentication, authorization, and capability policy;
- shared theme, locale, configuration, feature flags, and telemetry;
- cross-app event and state coordination;
- sub-app discovery, loading, lifecycle, health, and cleanup.

Sub-apps own:

- route-level business UI and local framework state;
- business-specific components and workflows;
- declared event publications and subscriptions;
- access to explicitly granted host capabilities.

Sub-apps do not render global navigation, directly mutate the master router or store, access another sub-app's DOM or state namespace, or depend on browser-global platform APIs when a host capability exists.

## Runtime Model

The master loads a versioned manifest, validates it, resolves declared capabilities, creates a scoped host bridge, creates a Shadow Root, and mounts the sub-app module. The runtime is framework-neutral: React, Vue, and other trusted ESM sub-apps implement the same lifecycle contract.

```ts
export interface MicroAppModule {
  mount(context: MicroAppMountContext): void | Promise<void>;
  activate?(): void | Promise<void>;
  deactivate?(): void | Promise<void>;
  unmount(): void | Promise<void>;
}
```

The mount context contains the Shadow Root mount target and only the host capabilities granted to that app.

## Manifest Contract

Each manifest declares identity, compatible runtime range, framework metadata, entry module, routes, permissions, capabilities, and event contracts. Routes are inputs to the master router and menu model; they do not grant the sub-app router ownership. Menu labels, usering, grouping, and visibility remain master configuration.

Capabilities are allowlisted and versioned. The v1 set is intentionally small:

- `navigation`
- `events.publish` and `events.subscribe`
- `state.read` and `state.write`
- `theme.read`
- `telemetry.emit`
- `logger`

HTTP, storage, dialogs, notifications, authentication context, and feature flags remain extension points rather than v1 requirements.

## Capability Bridge

The bridge is assembled per app. An app that does not declare or receive a capability cannot call it. State access is namespace-scoped, and event access is topic-scoped according to the manifest.

```ts
export interface HostBridge {
  navigation?: NavigationCapability;
  events?: EventCapability;
  state?: StateCapability;
  theme?: ThemeCapability;
  telemetry?: TelemetryCapability;
  logger?: LoggerCapability;
}
```

Cross-app state uses a framework-neutral state bus. Each app keeps its local Redux, Pinia, Zustand, or component state; only explicitly shared data crosses the bridge. Shared writes are validated and attributed to the calling app.

Events use versioned topic contracts. Publish and subscribe operations validate the app's allowlist and payload schema before delivery. Subscriptions always return cleanup functions and are automatically revoked when the app unmounts.

## UI Isolation

Each sub-app receives a dedicated Shadow Root. This prevents accidental CSS leakage between the shell and business UI while preserving in-page communication and shared state. The shell supplies theme values through CSS custom properties and the theme capability.

Shadow DOM is not treated as a JavaScript security boundary. Because modules are trusted internal code, isolation focuses on team boundaries, deterministic lifecycle, and capability governance. Direct global access is prohibited by platform conventions and linting, then observed through telemetry; it is not presented as protection against malicious code.

## Master Navigation

The master builds the navigation tree from its own menu configuration and validated sub-app route metadata. Sub-app manifests may contribute route identifiers, paths, titles, and permission requirements, but cannot contribute arbitrary menu UI.

Navigation requests use the host bridge. The master validates the destination against registered routes and current permissions, updates history, activates the destination sub-app, and deactivates or unmounts the previous one according to cache policy.

## Lifecycle and Cleanup

The sandbox runtime has explicit states: discovered, validated, loaded, mounted, active, inactive, failed, and destroyed. Invalid transitions fail with typed runtime errors.

Unmounting revokes bridge access and removes event subscriptions, state observers, DOM nodes, and runtime registrations. The mount context exposes a cleanup registry so timers, observers, and framework-specific disposers can be registered by the sub-app.

## Failure Handling and Observability

Manifest, capability, module-load, mount, and runtime errors are reported with the app id, version, route, lifecycle phase, and correlation id. A failing sub-app renders a master-owned fallback without taking down global navigation or other mounted apps.

Telemetry records manifest validation, load duration, mount duration, route changes, capability calls, rejected calls, event traffic, state synchronization, runtime errors, and unload duration.

## Repository Boundaries

The first implementation increment adds focused packages rather than the full future package matrix:

- `apps/master`: master-owned layout, menu, navigation, and mounting surface;
- `packages/bridge-core`: public bridge and lifecycle contracts;
- `packages/capability-manager`: manifest grants and scoped bridge creation;
- `packages/event-bus`: typed, topic-scoped event delivery;
- `packages/state-bridge`: namespaced shared-state access;
- `packages/shadow-host`: Shadow Root creation and cleanup;
- `packages/sandbox-runtime`: loading, lifecycle orchestration, and failure containment.

Existing `schema-core`, `component-registry`, framework runtimes, router, data engine, permission engine, CLI, and examples remain in place and integrate through public APIs.

## Verification

Tests must prove:

- the master, not sub-apps, renders menus and owns route transitions;
- each sub-app mounts into a separate Shadow Root;
- allowed event and state exchanges work across React and Vue examples;
- undeclared capabilities, topics, and state namespaces are rejected;
- route and permission checks occur before activation;
- unmount revokes subscriptions and bridge access;
- one sub-app failure leaves the master and other apps operational;
- manifests and examples pass schema validation;
- root tests, type checks, builds, and GitLab CI configuration remain valid.

## Deferred Scope

Untrusted-code isolation, iframe/process isolation, arbitrary remote third-party modules, HTTP and storage gateways, module-signature enforcement, canary loading, visual development tools, and long-lived inactive-app caching are deferred. Their future addition must preserve the bridge and lifecycle contracts defined here.
