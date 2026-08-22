---
"@camille/bridge-core": major
"@camille/capability-manager": major
"@camille/sandbox-runtime": major
---

Fixes the capability system for schema-validated manifests. Capabilities, event topics and isolation
are declared as descriptors by the JSON Schema but were read as bare strings, so a validated manifest
granted no capabilities at all and never reached the isolation mode it asked for.

`bridge-core` now models both forms and exports `declaredName`, `declaredTopic` and
`declaredIsolationMode`. Compile-time conformance assertions fail the build if the runtime manifest
type and the validated contract drift again.
