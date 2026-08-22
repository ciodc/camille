---
"@camille/state-bridge": major
"@camille/module-loader": minor
---

Read-only state scopes are now genuinely read-only: stored values are owned, deeply frozen copies,
so a scope granted read access can no longer mutate shared state in place. The store also isolates
subscribers and bounds write cycles, matching the event bus.

`RemoteModuleLoader` bounds its module cache with LRU eviction and exposes `invalidate(appId)`.
