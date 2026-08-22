# Security Policy

Camille loads and executes remote code on behalf of a host application. Its security properties are
the product, so vulnerability reports are treated as defects of the highest severity.

## Reporting a vulnerability

Do not open a public issue. Report privately through the project's GitLab instance
(**Secure → Vulnerability report**, or a confidential issue on this project) and include:

- the affected package and version;
- a minimal manifest, catalog record, schema, or HTML entry that reproduces the behaviour;
- what boundary the input crosses and what it reaches that it should not.

You will get an acknowledgement within three business days and a remediation plan within ten.

## Scope

In scope — anything that lets untrusted input cross a boundary it should not:

- executing code that was not covered by a verified integrity digest;
- loading a module, manifest, schema, catalog, or asset from an origin outside the effective allowlist;
- a sub-app reaching a capability it was not granted, or another app's state, events, or storage;
- escaping the declared isolation mode, or reading host credentials, tokens, or cookies;
- forcing a version downgrade, or defeating a kill switch or rollback;
- authorization decisions that fail open rather than closed.

## What the capability system guarantees, per isolation mode

This is the most important thing to understand before trusting Camille with a boundary it does not
hold. The capability model, the policy engine, the origin allowlists and the audit trail are three
different strengths of control depending on how an application is isolated.

| Isolation    | Sub-app code runs in        | Capabilities are    | A malicious module can                                                            |
| ------------ | --------------------------- | ------------------- | --------------------------------------------------------------------------------- |
| `shadow-dom` | the host realm              | an API convention   | call `fetch`, read `localStorage`, touch `history`, and read host memory directly |
| `light-dom`  | the host realm              | an API convention   | the same, plus affect host styling                                                |
| `iframe`     | a separate realm and origin | a security boundary | only what the bridge protocol and frame sandbox permit                            |

For the two in-realm modes there is **no runtime interception of globals**. `HostBridge` hands an
application the capabilities it declared, but nothing stops it from ignoring the bridge entirely.
`pnpm check:platform-globals` is a build-time lint over source you control; it does nothing to a
remote module fetched from a CDN. Treat capability scoping in these modes as a guardrail against
mistakes and a description of intent — not a defence against a hostile module.

What integrity verification and catalog signing _do_ guarantee is delivery: the bytes that execute
are the bytes the publisher signed, from an origin the host allowlisted, at a version the control
plane selected. The threat model is therefore **trusted publisher, verified delivery** — not
untrusted code contained. If a publisher is not trusted, `iframe` is the only mode that contains it,
and code needing a stronger boundary than an iframe must run on a separate origin or in a separate
process.

The client-side `PolicyEngine` decides what a sub-app may ask the host for, and its audit events are
generated in the browser. Both are useful for shaping behaviour and for observability, and neither
is an authorization record: a client can forge or omit either. **Every privileged action must be
authorized again server-side, against the session, before it takes effect.** The client-side
decision exists to avoid presenting actions that would be refused, not to decide whether they are
allowed.

## Where rollback is decided

`HealthRollbackController` is a per-browser last resort: it counts failures in one session and can
fall back after a threshold. It is not the fleet's decision, and relying on it means every client
independently discovers a bad version after its own users have already hit it.

The authoritative signal is the catalog's `killSwitch`, set centrally from aggregated health.
`TransportHealthReporter` sends local health to a collector so that decision can be made once, from
evidence, and propagated to every client through the catalog. A deployment that ships the client
without the collector has local mitigation only.

Out of scope — documented and deliberate limits:

- JavaScript isolation _within_ the host realm. `shadow-dom` and `light-dom` are trusted-code modes;
  `iframe` is the only boundary offered for lower-trust code, and code needing a stronger boundary
  must run on a separate origin. See `docs/platform-runtime-governance.md`.
- Denial of service by a host-registered application against its own host.
- Findings that require an already-compromised host, build pipeline, or signing key.

## Expectations for host applications

Camille supplies mechanism; a host that leaves it unconfigured is not protected by it:

- supply a `CatalogVerifier`; `allowUnsignedCatalogs` is a development-only escape hatch;
- supply the host `allowedOrigins`, which are intersected with each manifest's own declaration;
- keep `transportPolicy.integrity` at `required`;
- issue permissions from a server-side identity source and re-verify them server-side on every
  privileged action. Client-side permission checks govern presentation, never authority;
- send the Content-Security-Policy as an HTTP **header**, not only the `<meta>` element in
  `index.html`. `frame-ancestors` is ignored in a meta policy, so clickjacking protection exists
  only if the header is served. `frame-ancestors 'none'` is the right default for the shell. The
  verified ESM runtime requires `blob:` in `script-src` and every exact approved module origin in
  `connect-src`; do not add remote origins to `script-src`.
