---
"@camille/event-bus": major
"@camille/state-bridge": major
"@camille/capability-manager": major
"@camille/bridge-core": major
---

Events and state are now partitioned by tenant, so two tenants in one session never see each other's
topics or namespaces. Event payloads are delivered as owned, frozen copies, so one subscriber cannot
rewrite what later subscribers receive.

Fixes manifest-declared event topics, which were refused entirely: the capability layer passed event
descriptors where topic strings were expected. `MicroAppManifest.events` now matches the JSON Schema
it is validated against.
