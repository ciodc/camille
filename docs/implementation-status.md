# Camille Production-Readiness Status

This status covers repository-local implementation. External GitLab credentials, object storage, CDN endpoints, signing keys, telemetry collectors, service-worker hosting, SSR endpoints, catalog signing infrastructure, and review-app infrastructure remain deployment configuration and are never committed.

## How to read this document

Earlier revisions listed a contract and its implementation under one heading, so interfaces with no
implementation appeared as completed features. The three sections below are now kept distinct:

- **Implemented** — code exists in this repository, is exercised by tests, and runs by default.
- **Contract only** — a type or interface exists and the runtime accepts it, but the host must
  supply the implementation. Nothing here works unless a host wires it up.
- **External activation required** — implementation exists; the remaining work is infrastructure.

## What the client cannot decide

Three controls in this repository inform a decision that is owned elsewhere, and are not that
decision. `SECURITY.md` and `docs/platform-runtime-governance.md` cover this in full.

- The client-side `PolicyEngine` shapes the interface and produces hints. Authorization happens
  server-side, against the session, or it does not happen.
- Capability scoping is a security boundary only under `iframe` isolation. Under `shadow-dom` and
  `light-dom` a module runs in the host realm and can bypass the bridge entirely; the guarantee
  there is verified delivery of trusted code, not containment of untrusted code.
- `HealthRollbackController` is a per-browser last resort. Fleet rollback is the catalog kill
  switch, set from aggregated health reported by `TransportHealthReporter`.

## Contract only — a host must supply the implementation

These are extension points, not features. A host that does not supply them gets the documented
degraded behaviour, which in every case below is either "no telemetry" or "fails closed".

- `IdentityProvider` — Camille ships `EndpointIdentityProvider`, which resolves a subject from a
  same-origin session endpoint, but the endpoint itself is host infrastructure. With none
  configured, the shell holds the anonymous subject and grants no permission.
- `CatalogVerifier` — `WebCryptoCatalogVerifier` verifies detached signatures, but the trusted
  public keys and their rotation are host-owned. `DynamicCatalogResolver` refuses to construct
  without a verifier unless `allowUnsignedCatalogs` is set explicitly for development.
- `TelemetryExporter` and `AuditSink` — `BatchingTelemetryExporter` and `TransportAuditSink` ship
  with the platform; the collector endpoints they post to are host infrastructure.
- `LastKnownGoodStore` and the `storage` capability backing — `PersistentLastKnownGoodStore` and a
  durable key/value backing are provided; the host chooses the store. Defaults are in-memory and
  do not survive a reload.
- ABAC policies, share-scope providers, plugin implementations, and the component and data-source
  registries — symbolic names in schemas resolve against host registrations by design.

## Implemented

- Canonical versioned integrated-manifest JSON Schema, TypeScript types, CLI/root validation, runtime ranges, versioned capabilities, event schemas, services, permissions, entry and module-graph integrity metadata, isolation, routing, prefetch, dependency sharing, instances, lifecycle cache policies, composition, budgets, compatibility, rollout, SSR, and offline-cache policies.
- Build-time resolution of symbolic references: `linkSchema` checks every component type, data-source name and permission against a host registry, with suggestions for near-miss names. Wired into `validate:schemas`, so an unregistered symbol fails the pipeline instead of the render.
- Per-component prop contracts: registrations may declare a props validator and URL-bearing props, both enforced by the React and Vue renderers before a component receives its props.
- Schema-plane retrieval held to the same standard as the module plane: host-owned origin allowlist, `credentials: "omit"`, `redirect: "error"`, pinned `accept`, timeout, and a response byte cap.
- Component tree bounds — maximum depth, node count, and payload size — plus document-unique component ids, with an opt-in mode that requires ids on every node.
- A React error boundary per sub-app subtree, so a render-time throw is contained to the application that caused it rather than unmounting the shell.
- Master-owned menu, breadcrumbs, route permissions, initial deep links, longest-prefix nested routes, redirects, not-found fallback, `popstate`, browser history, embedded route synchronization, and route read/write capabilities.
- Local and remote module loaders with host-owned origin allowlists intersected against each manifest's declaration, manifest validation, runtime compatibility, timeout, bounded retries, export validation, cancellation, cache eviction, HTML-entry Module Federation, classic and ESM containers, stylesheet projection, and iframe-isolated legacy delivery.
- Integrity that binds verification to execution without breaking module resolution: direct ESM and ESM federation-container graphs are generated from production artifacts, every reachable module is verified, a Camille-owned enforced shim runtime covers the execution fetch, and the original HTTPS entry remains the base for relative chunks. Classic Module Federation remotes additionally carry native `script.integrity`.
- HTML entries parsed with `DOMParser` rather than regular expressions, so declarations inside comments, `template`, and `noscript` are ignored and a `<base>` cannot be smuggled in from inert markup.
- Network-aware idle, visible, hover, predictive, and eager prefetch with save-data, effective-network, byte, and concurrency controls. Prefetch retrieves resources without executing business modules.
- Shared dependency governance with singleton/version declarations and explicit shared, bundled-fallback, or rejected decisions before remote execution.
- Multi-instance application identities, instance limits, application- or instance-scoped state/events, instance-aware telemetry, health, circuit breakers, cleanup, and inspector records.
- Extended lifecycle support for bootstrap, mount, activate, deactivate, suspend, resume, snapshot, restore, and unmount. Runtime policies implement retain, retain DOM, retain runtime, snapshot state, and full unmount behavior.
- Capability-scoped navigation, embedded routes, schema-validated events, namespaced state, theme, telemetry, logging, HTTP, storage, dialogs, notifications, i18n, configuration, and feature flags.
- Usered runtime plugin hooks around manifest, resource, mount, unmount, and failure operations. Plugin rewrites remain HTTPS and do not bypass manifest, integrity, origin, capability, policy, or audit controls.
- Development-only runtime inspector exposed through `window.__CAMILLE_DEVTOOLS__`, including app/instance identity, lifecycle state, route, isolation, capabilities, dependency decisions, measurements, and failures.
- Dynamic catalog and channel resolution with signature verification over canonical record bytes, optional freshness windows, tenant overrides, deterministic canaries, kill switches, reload-surviving last-known-good recovery, and health-threshold rollback. Signature failures fail closed and never reach last-known-good; only transport failures do.
- Governed child composition with child allowlists and maximum nesting depth. Child loading remains kernel-owned.
- Lifecycle and resource budget contracts covering bytes, request count, lifecycle duration, long tasks, heap growth, timers, and listeners, plus health/circuit integration.
- Manifest, event, and capability compatibility policies with deprecation deadlines and candidate-versus-previous comparison services.
- SSR fragment descriptors and bounded SSR retrieval with allowlisted origins, explicit hydration strategy, content-type validation, timeout, and byte limits. Browser bundles are not executed by the SSR contract.
- Version-scoped service-worker policy generation for immutable assets, superseded-cache cleanup, cache-first or stale-while-revalidate behavior, and network-failure fallback.
- Fail-closed policy engine and structured audit events, with a batching transport sink and a composite sink. Deny decisions flush immediately.
- Shadow DOM and light DOM host adapters, deterministic cleanup/revocation, lifecycle telemetry, correlation IDs, health registry, load budgets, circuit breaker, and master-owned failure UI.
- React, Vue, and Angular-compatible lifecycle contracts; production migration guidance for existing SAP-facing applications; explicit iframe path for legacy or lower-trust applications.
- Per-app gzip budgets covering both totals and the largest chunk, CSP headers, a recursive direct-global boundary check across every source file, contract checks, oxlint, Prettier for structured data and prose, enforced coverage thresholds, production license allowlist, dependency audit, secret detection, dependency scanning, and CycloneDX SBOM generation.
- Playwright production-preview coverage for master navigation, deep linking, isolated roots, browser back navigation, and the real enforced verified-ESM importer under production CSP, including fetch-level retry before shim failure caching.
- 165 unit tests across all 20 test-bearing packages, run without bail so one red package cannot mask the rest. They cover validation, schema bounds, identity, lifecycle, denial, cleanup, failure isolation, cache policy, iframe dispatch, dependency conflicts, prefetch, rollout, catalog signing, route synchronization, schema-plane transport, SSR, compatibility, budgets, and resilience state transitions.
- GitLab jobs for validation, tests, builds, security, SBOM, package publication, schema artifact publication, review environments, protected promotion, and rollback. Release scripts are dry-run by default and mutation requires protected variables.

## External activation required

- Configure protected GitLab variables listed in `docs/gitlab-operations.md`.
- Stand up the session endpoint that issues subjects and permissions, and re-verify every privileged action server-side. Client-side permission checks govern presentation, never authority.
- Generate catalog signing keys, publish the public keys to hosts, and sign catalog records in the publish pipeline.
- Provide registry, object-store, CDN, service-worker, SSR, catalog, and review deployment commands and restrict production environments to authorized approvers.
- Configure catalog-signing verification, provenance identity, and immutable release/channel publication.
- Configure telemetry exporters, runtime inspector ingestion where required, operational dashboards, health rollback automation, and alerting.
- Configure iframe CSP/frame policies and approved sandbox tokens for each legacy application.
- Serve the Content-Security-Policy as an HTTP header. The `<meta>` policy in `index.html` covers
  the directives a meta policy can carry; `frame-ancestors` is ignored there and must come from the
  header, so framing protection does not exist until the host sends it. The header must include
  `blob:` in `script-src` and every exact approved module origin in `connect-src`.
- Publish generated service-worker source from an approved same-origin endpoint; browser blob URLs are not a production deployment mechanism.
- Deploy and secure SSR fragment endpoints separately from browser bundles.
- Run the full pipeline on a real GitLab project and perform staging rollout, canary, last-known-good, rollback, iframe, SSR, and offline-cache drills.

These are environment operations, not missing repository contracts or runtime services. Local and CI dry-run paths validate configuration without requiring credentials.

## Explicitly deferred product scope

The repository does not include a visual schema builder, graphical runtime inspector UI, AI schema generation, or arbitrary hostile JavaScript execution in the host realm. Lower-trust JavaScript is supported only through iframe isolation; code requiring a stronger boundary must run in a separate process or origin-isolated application.
