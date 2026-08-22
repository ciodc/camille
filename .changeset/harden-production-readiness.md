---
"@camille/module-loader": minor
"@camille/microapp-router": minor
"@camille/permission-engine": minor
"@camille/schema-core": minor
"@camille/observability": minor
"@camille/policy-engine": minor
"@camille/platform-services": minor
"@camille/dev-tools": patch
---

Close the production-readiness gaps found in the architecture review.

Integrity now binds verification to execution: an ESM entry is fetched once, hashed, and
instantiated from that buffer. Catalog signatures are implemented and required, and verification
failures fail closed instead of downgrading to last-known-good. Host-owned origin allowlists are
intersected with each manifest's own declaration. HTML entries are parsed with `DOMParser`. Schema
retrieval is bounded like module retrieval. Identity is fail-closed. Telemetry no longer blocks the
lifecycle, and durable telemetry and audit sinks ship with the platform.

Manifest validators are precompiled, so strict Ajv validation runs in the browser under a CSP
without `unsafe-eval`.
