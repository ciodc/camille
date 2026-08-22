# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html); per-package versions are managed with
changesets.

## [Unreleased]

### Security

- **Integrity verification now covers the bytes that execute.** The ESM entry path fetched a module
  to hash it and then fetched the URL again to run it, so verification and execution could observe
  different responses. Entries are now fetched once and instantiated from the verified buffer.
- **Catalog signature verification is implemented and required.** `WebCryptoCatalogVerifier` verifies
  detached signatures over canonical record bytes with host-owned keys. `DynamicCatalogResolver`
  refuses to construct without a verifier unless `allowUnsignedCatalogs` is set explicitly.
- **Catalog resolution fails closed on verification failure.** A forged record previously fell
  through to last-known-good, turning signature failure into a silent version downgrade. Only
  transport failures now reach the fallback.
- **The host owns the origin allowlist.** A manifest's `allowedOrigins` is intersected with the
  host's rather than trusted on its own, so a manifest can no longer widen its own boundary.
- **HTML entries are parsed with `DOMParser`.** Regex scanning treated tags inside comments,
  `template` and `noscript` as live declarations, and honoured a `<base>` anywhere in the document.
- **Schema fetches are bounded like module fetches.** `MicroAppRouter` now enforces an origin
  allowlist, `credentials: "omit"`, `redirect: "error"`, a timeout, a pinned `accept` header and a
  response byte cap. The schema plane previously had none of these.
- **HTML entry manifests must declare `integrity`.** The conditional schema branch required
  `federation` but not `integrity`.
- **Identity is fail-closed.** Permissions came from a build-time `VITE_PERMISSIONS` default.
  `EndpointIdentityProvider` resolves the subject from a server session and grants nothing when
  identity cannot be established.

### Added

- Component tree bounds — maximum depth, node count and byte size — plus document-unique component
  ids, with an opt-in `requireNodeIds` mode.
- `BatchingTelemetryExporter` and `TransportAuditSink` for durable, non-blocking observability.
- `PersistentLastKnownGoodStore` and a durable backing store for the `storage` capability.
- `SubAppErrorBoundary` so a render-time throw is contained to the sub-app that caused it.
- Workspace coverage reporting with enforced thresholds (`pnpm coverage`).
- ESLint and Prettier, `.nvmrc`, `LICENSE`, `SECURITY.md`, `CONTRIBUTING.md`, `CODEOWNERS`.
- Changesets-based release versioning.

### Changed

- Telemetry export no longer blocks the lifecycle. `Telemetry.span` queues records with a bounded
  drop-on-full queue; a slow or failing collector can no longer stall a mount.
- The shell validates its bundled manifests with the Ajv validator rather than a hand-rolled check,
  and supplies `supportedCapabilities` and `transportPolicy` to the remote loader.
- `pnpm test` no longer bails on first failure, so one red package stops masking the rest.
- `check:platform-globals` walks every source file instead of four hardcoded filenames.
- Bundle budgets check per-app totals as well as the largest chunk, and cover `framework-demo`.
