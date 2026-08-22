---
"@camille/module-loader": major
"@camille/event-bus": major
"@camille/state-bridge": major
"@camille/microapp-runtime": major
"@camille/microapp-runtime-vue": major
"@camille/host-config": minor
"@camille/policy-engine": minor
"@camille/observability": minor
---

Verified ESM entries no longer break code-split modules silently: an entry whose specifiers cannot
resolve from a blob base is refused with a clear message, blob URLs live as long as the module, and
`entryExecution: "trusted-url"` preserves the original base for hosts that accept the verification
gap.

Event and state boundaries carry JSON values only, since freezing cannot make a `Map`, `Set` or
`Date` immutable. Renderers localize before validating, so a URL produced from a message key is
screened. Batch exporters retry failed sends instead of discarding them. Hosts pass a tenant
partition to `CapabilityManager`.
