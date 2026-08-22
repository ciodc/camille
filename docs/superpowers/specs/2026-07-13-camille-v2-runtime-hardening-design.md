# Camille v2 Runtime Hardening Design

**Date:** 2026-07-13

**Status:** Approved design

## Goal

Release Camille v2 as a breaking, production-oriented runtime API that fixes every core gap exposed by the App pilot. The release must make secure routing, authorization, lifecycle, integrity, dependency governance, diagnostics, and recovery the default behavior rather than responsibilities that each host assembles independently.

## Scope

Camille v2 includes:

- A framework-neutral application controller as the recommended host integration API.
- Route ownership and authorization on every navigation source.
- Live permission updates and revocation.
- Serialized and cancellable application lifecycle transitions.
- Complete, conformance-tested cache-policy behavior.
- Single-consumption resource integrity and provenance-aware federation loading.
- Portable manifest-relative URL resolution and environment-scoped transport policy.
- Fail-closed capability and dependency negotiation.
- Typed diagnostics and default composition of health, budgets, circuit breaking, retry, and last-known-good recovery.
- Strong cross-field manifest semantic validation.
- Independent repositories and release pipelines for hosts, sub-applications, and remote pages.
- A lean registration API that hides internal runtime package composition.
- First-class single-route remote pages delivered as JavaScript plus CSS.
- An optional declarative schema-page renderer backed by registered components, services, and actions.
- A minimal public package surface with independently usable contracts and optional framework adapters.
- Framework adapter and end-to-end regression coverage.
- Camille v2 migration documentation.

App-specific storage parsing, sidebar structure, menu rendering, and business permissions remain in the App adapter. Camille supplies typed projections and integration hooks without depending on those application details.

## Architecture

### Application controller

`ApplicationController` is the only recommended host entry point. It consumes a validated integrated manifest and coordinates manifest resolution, permissions, routes, module loading, sandbox instances, capabilities, lifecycle, observability, and recovery.

Lower-level packages remain independently testable services. Primitives that can bypass controller invariants are internal or explicitly documented as advanced APIs. The controller fails closed when it cannot prove route ownership, authorization, capability compatibility, integrity, dependency provenance, or lifecycle safety.

Each application instance has a stable `appId` and `instanceId` plus an explicit transition state:

```text
idle -> loading -> mounting -> active -> inactive/suspended/unmounted -> destroyed
```

Only one state-mutating transition runs per instance. A newer navigation or destruction request aborts obsolete loading and mounting work. Completion callbacks verify that their operation is still current before attaching resources or committing state.

### Package boundaries

- `@camille/runtime` is the primary host package. It exposes the controller and lean registration workflows while composing internal runtime services.
- `@camille/contracts` contains dependency-light TypeScript types and lifecycle contracts that can work independently.
- `@camille/vue` and `@camille/react` are optional framework adapters.
- `@camille/schema-page` is the optional declarative page renderer.
- Application controller, schema validation, permissions, capabilities, loading, sandboxing, observability, health, budgets, rollout, policy, and dependency governance remain focused internal services behind `@camille/runtime`.
- Internal packages may remain separately testable and publishable for advanced integrators, but ordinary hosts and sub-applications must not need to import or manually compose them.

## Repository and Deployment Independence

Camille does not require a monorepo. A host, each full sub-application, each remote page, and shared component libraries may live in separate Git repositories with independent ownership, CI pipelines, versions, and release schedules.

The integration boundary is a published artifact contract rather than a source-code workspace relationship. A remote producer publishes:

- An immutable versioned manifest.
- JavaScript and CSS artifacts or a declarative page schema.
- Integrity metadata for every executable and projected stylesheet.
- Optional source maps and diagnostics metadata that are not required for execution.

The host references a manifest URL or an inline registration descriptor. It must not depend on PNPM workspaces, relative source paths, synchronized commits, or direct imports from a sub-application repository.

The Camille monorepo remains valid for developing Camille itself and for examples, but it is never a deployment requirement.

## Lean Registration API

The default host workflow requires only the runtime and an optional router adapter:

```ts
import { createCamille } from "@camille/runtime";
import { vueRouterAdapter } from "@camille/vue";

const camille = createCamille({
  router: vueRouterAdapter(router),
  permissions
});

await camille.registerApp("https://cdn.example.com/user/manifest.json");
```

Registering one route does not require defining or pretending to own a multi-route sub-application:

```ts
await camille.registerPage({
  route: "/userPayManage/userManage",
  manifest: "https://cdn.example.com/user/manage.json"
});
```

`registerApp()` registers all routes declared by an application manifest. `registerPage()` registers exactly one route and rejects descriptors or manifests that declare additional routes. Both APIs internally create the loader, sandbox, capability scope, permission binding, lifecycle controller, diagnostics, and router integration.

Advanced dependency injection remains available through `createCamille()`, but secure defaults require no manual construction of event buses, state stores, permission engines, capability managers, module loaders, or sandbox runtimes.

## Registration Unit Types

Camille supports three explicit registration units:

```text
Route
 |- remote-page: one route backed by JavaScript and CSS
 |- schema-page: one route rendered from a declarative component schema
 `- remote-app: one independently deployed application with one or more routes
```

### Remote page

A remote page is the smallest executable deployment unit. Its descriptor contains one fixed route and one remote entry:

```ts
await camille.registerPage({
  id: "user-management",
  route: "/userPayManage/userManage",
  permission: "UserManagement",
  entry: {
    type: "remote-page",
    script: "https://cdn.example.com/user-page/index.js",
    styles: ["https://cdn.example.com/user-page/index.css"],
    export: "default",
    integrity: {
      script: "sha384-...",
      styles: {
        "https://cdn.example.com/user-page/index.css": "sha384-..."
      }
    }
  }
});
```

The JavaScript exports the minimal standalone contract:

```ts
export interface RemotePageModule {
  mount(context: PageMountContext): void | Promise<void>;
  unmount(): void | Promise<void>;
  activate?(): void | Promise<void>;
  deactivate?(): void | Promise<void>;
  snapshot?(): unknown | Promise<unknown>;
  restore?(state: unknown): void | Promise<void>;
}
```

Only `mount` and `unmount` are required. Camille owns stylesheet installation and removal, integrity verification, cancellation, permission checks, target creation, and cleanup. A remote page can be built and released without importing the full host runtime; it needs only types from `@camille/contracts` when TypeScript assistance is desired.

### Remote application

A remote application keeps the integrated-manifest model for multiple routes, richer capabilities, shared state, federation, nested lifecycle, and cache policies. It uses the same controller invariants as remote pages but does not impose its complexity on the single-page case.

## Routing and Authorization

The manifest route table is authoritative. Every navigation source uses the same controller pipeline:

1. Normalize path, query, and hash into a canonical route state.
2. Confirm the destination lies within `routing.basePath`.
3. Match exactly one declared route using deterministic route semantics.
4. Resolve redirects with missing-target and cycle detection.
5. Evaluate the matched route permission against the current permission subject.
6. Commit the host and embedded route only after authorization succeeds.

This applies to initial deep links, host router changes, browser history, redirects, subapp `route.write`, and programmatic host navigation.

The route capability no longer calls a raw router replacement function. It submits a route request to the controller. Unauthorized, undeclared, and out-of-boundary destinations produce typed errors and security diagnostics. Hosts may add a framework router guard as defense in depth, but correctness does not depend on that guard.

Route state supports string, null, and repeated query values. Equality uses canonical sorting rather than object insertion user.

## Live Permissions

`PermissionEngine` accepts a replaceable subject and exposes change events. A subject update causes the controller to:

- Recompute accessible routes and menu projections.
- Reevaluate every active instance.
- Revoke affected capability scopes immediately.
- Leave or destroy an instance whose active route is no longer authorized.
- Emit structured authorization-change diagnostics.

Granting a permission makes the corresponding routes available without reloading the shell. Removing a permission cannot leave an already mounted application authorized by stale state.

## Remote Loading and Integrity

### Portable resource resolution

Relative entry, federation, asset, stylesheet, preload, and SSR URLs resolve against the URL of the manifest that declares them. Absolute URLs remain supported subject to transport and origin policy. Promoting the same manifest artifact between origins must not require rewriting localhost or environment-specific URLs.

Loopback HTTP is not accepted by schema validation alone. Runtime transport policy defaults to HTTPS and requires an explicit `allowInsecureLoopback` development setting.

### Verified resources

Every remote resource passes through a single acquisition pipeline:

1. Resolve its canonical URL.
2. Enforce transport, origin, redirect, credential, content-type, and byte-budget policy.
3. Fetch once.
4. Verify the declared digest over the returned bytes.
5. Consume those exact verified bytes.
6. Record provenance and measurements.

HTML is parsed from its verified buffer. JavaScript and CSS are executed or projected only from verified bytes or through browser-native SRI tied to the same digest.

HTML-federated applications must provide an integrity-protected asset manifest covering the remote entry, executable chunks, dynamic chunks, and projected stylesheets. An executable or stylesheet request absent from the asset manifest fails closed. CSP remains defense in depth.

### Federation registry

Federation containers are registered by remote name, canonical remote-entry URL, application version, share scope, and integrity digest. An existing global or registry entry with conflicting provenance is rejected. Module cache keys include all integrity digests and asset-manifest identity.

The controller exposes explicit invalidation for rollout, rollback, and incident recovery. Deployments use immutable versioned resource URLs; invalidation is not a substitute for immutable artifacts.

## Capability and Dependency Governance

Capability negotiation is fail closed. Every requested capability name and version must appear in the controller's supported-capability registry. Unknown capabilities and unsupported versions stop loading before application code executes.

Route authorization is a capability invariant. Route reads expose only the current owned route, and route writes always enter the controller navigation pipeline.

Shared dependency decisions are validated against actual Module Federation share-scope provider records rather than only declared host version strings. Diagnostics record the provider, resolved version, singleton status, and fallback decision. Approved legacy window globals use an explicit typed dependency adapter and remain visible to governance and diagnostics.

## Lifecycle and Cache Policies

The controller creates one operation queue and one `AbortController` lineage per application instance. Abort signals flow through manifest loading, resource loading, federation initialization, framework mounting, and cache-policy transitions.

Cache policies have these required semantics:

- `unmount`: unmount UI, dispose application runtime state, revoke the capability scope, and release sandbox resources.
- `retain-dom`: deactivate and detach the existing DOM projection, then reattach and activate it on return.
- `retain-runtime`: suspend the runtime instance, dispose the old host projection, create a new projection on return, then resume the instance.
- `snapshot-state`: capture state, fully unmount, create a new instance on return, restore the snapshot, and activate it.
- `retain`: keep the application mounted in its stable host and mark it inactive until activation.

Loader and stylesheet wrappers preserve every optional lifecycle method: `bootstrap`, `activate`, `deactivate`, `suspend`, `resume`, `snapshot`, and `restore`.

Partial mount failure returns the application to a retryable clean state. A failed framework mount cannot leave module-level instance markers, capability scopes, projected styles, or route subscriptions active.

## Cleanup Semantics

Cleanup is exhaustive and failure-isolated:

- Every registered cleanup callback runs even if another callback fails.
- Capability scopes are revoked in `finally` semantics.
- DOM, sandbox, event, state, timer, and listener resources are always released.
- The primary lifecycle failure is preserved.
- Cleanup failures are attached as structured secondary causes.
- Instance registry entries are released only after cleanup completes.

Repeated cleanup and destruction calls are idempotent.

## Diagnostics and Recovery

Camille v2 defines typed error codes for:

- Manifest structure and semantic validation.
- Transport, origin, credentials, content type, budget, and integrity.
- Capability and dependency negotiation.
- Route ownership and authorization.
- Federation registration and initialization.
- Loading, mounting, lifecycle, cleanup, and cancellation.
- Health, circuit breaker, rollout, and recovery.

Every diagnostic contains application ID, version, instance ID, route, stage, correlation ID, retryability, timestamp, provenance where applicable, and primary/secondary causes.

The default controller wires telemetry, health registry, load and lifecycle budgets, circuit breaking, bounded retry, rollout selection, and last-known-good recovery into the execution path. Hosts may replace adapters but cannot disable security invariants. User-facing adapters receive typed recovery actions such as retry, reset, or select last-known-good.

## Manifest Semantic Validation

Structural JSON Schema validation is followed by semantic validation enforcing:

- Unique route paths.
- All routes and redirects remain within `routing.basePath`.
- Redirect targets exist and redirect graphs are acyclic.
- Route permissions appear in the manifest permission declaration.
- Entry and asset origins satisfy declared origin policy after URL resolution.
- Credential mode is explicit and compatible with origin mode.
- Cache policies are compatible with required lifecycle exports before the policy is exercised.
- Asset manifests cover every executable and projected stylesheet.
- Federation descriptors, HTML hints, share scope, and integrity metadata agree.
- Capability declarations contain no duplicate names with conflicting versions.
- `remote-page` manifests declare exactly one route, one script entry, and integrity for every script and stylesheet.
- `schema-page` manifests declare exactly one route and reference only registered renderer, component, service, and action identifiers.

Semantic errors include stable machine-readable paths and codes.

## Framework Adapters

Framework-neutral routing and authorization remain in the controller. Vue Router and browser-history adapters provide:

- Awaited initial synchronization.
- Usered host-to-child and child-to-host updates.
- Canonical route-state conversion.
- Transition cancellation.
- Error propagation into controller diagnostics.
- Host guard integration as defense in depth.

Router and application-store instances are created per mounted application instance. Integration mode is provided through mount context rather than global flags.

## Declarative Schema Pages

`@camille/schema-page` provides a first-class `schema-page` registration type for routes that can be expressed as a component tree rather than arbitrary remote JavaScript. The model is similar to component-schema systems used by administrative UI frameworks while remaining independent from Ant Design Pro.

```json
{
  "id": "user-management",
  "route": "/userPayManage/userManage",
  "permission": "UserManagement",
  "page": {
    "type": "schema-page",
    "renderer": "antd-pro",
    "schema": {
      "component": "ProTable",
      "title": "订单管理",
      "request": {
        "service": "users.list"
      },
      "columns": [
        {
          "title": "订单号",
          "dataIndex": "userNo"
        },
        {
          "title": "状态",
          "dataIndex": "status",
          "component": "StatusTag"
        }
      ]
    }
  }
}
```

Schemas may reference only identifiers registered by the host or an approved renderer package:

- Components and layouts.
- Data services and query definitions.
- Named actions and navigation intents.
- Formatters, validators, and visibility rules.
- Permission-controlled UI regions.

The schema format does not permit arbitrary JavaScript source, `eval`, dynamic imports, inline event-handler code, or unrestricted global access. Business logic that cannot be represented through registered services and actions must use a `remote-page` module instead.

Schema validation occurs before route registration. The renderer receives the same permission subject, typed diagnostics, lifecycle target, cancellation signal, and cleanup registry as executable pages. Renderer packages are optional and do not become dependencies of `@camille/runtime` unless installed and selected.

## Testing

Implementation follows red-green-refactor for every behavior. Required coverage includes:

- Sibling-route permission escalation.
- Subapp navigation outside its route boundary.
- Host navigation to an unauthorized sibling route while the component is reused.
- Permission grant, refresh, and revocation while active.
- Rapid leave/return, obsolete mount cancellation, and detached hosts.
- Partial framework mount failures followed by successful retry.
- Conformance tests for all five cache policies.
- Multiple cleanup failures with complete resource release.
- Federation conflicts by URL, version, share scope, and integrity.
- Same-version republishing with a different digest.
- Single-fetch verification and consumption.
- Rejection of altered or unlisted lazy chunks and stylesheets.
- Relative manifests promoted across origins.
- Production rejection and explicit development acceptance of loopback HTTP.
- Unknown capabilities and unsupported versions.
- Actual share-scope dependency mismatch and approved legacy globals.
- Route, redirect, permission, origin, credential, and asset semantic failures.
- Typed diagnostics, retry, circuit breaking, and last-known-good recovery.
- Independent host and page repositories connected only through published artifacts.
- Minimal `registerApp()` and `registerPage()` host workflows without low-level runtime imports.
- Single-route JavaScript and CSS page loading, projection, and cleanup.
- Declarative schema-page validation and rendering with rejection of executable schema content.

Package-level controller tests carry framework-neutral behavior. Adapter tests cover framework conversion and guards. Playwright validates the complete host/subapp path, including the App-discovered sibling-route escalation scenario.

## Release and Migration

Camille v2 intentionally provides no compatibility shim for the unsafe v1 host-composition API. All Camille packages, examples, manifests, documentation, and framework demos advance together.

Migration documentation maps v1 loader, sandbox, capability, permission, route, and cache-policy composition to the new controller API. It explicitly identifies security behavior that is now mandatory and documents development-only transport settings, asset-manifest generation, dependency adapters, and deployment promotion.

Migration documentation also shows how to split an existing monorepo into independently released host and page repositories, replace manual low-level package composition with `@camille/runtime`, convert a one-route application into `registerPage()`, and choose between `remote-page` and `schema-page` delivery.

## Acceptance Criteria

- Every identified Camille core gap from the App pilot has an implemented controller or package invariant and a regression test.
- The previously reproduced route escalation is denied from both host-originated and subapp-originated navigation.
- No remote executable or projected stylesheet runs without verified provenance.
- Permission revocation takes effect without a shell reload.
- All cache policies pass shared lifecycle conformance tests.
- Lifecycle races and cleanup failures leave no active scope or detached-host mount.
- Federation conflicts cannot silently reuse stale containers.
- The same relative manifest artifact works across allowed deployment origins.
- Controller diagnostics identify failure stage, identity, route, correlation, retryability, and causes.
- Hosts, remote applications, and individual pages can build and release from separate Git repositories without workspace dependencies.
- A normal host integration imports only `@camille/runtime` plus its selected framework adapter.
- A remote page can implement the lifecycle contract with no runtime dependency and optional type-only use of `@camille/contracts`.
- `registerPage()` accepts exactly one route and loads a verified JavaScript bundle with its verified CSS without requiring a full sub-application manifest.
- `schema-page` registers one route through a validated declarative schema and cannot execute arbitrary schema-supplied code.
- Unit tests, type checks, builds, contract checks, schema validation, bundle checks, global-boundary checks, and Playwright tests pass.
