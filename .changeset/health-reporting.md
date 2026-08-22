---
"@camille/module-loader": minor
---

Adds `TransportHealthReporter` so local health reaches a central collector, letting fleet rollback
be decided once from aggregate evidence rather than independently in every failing browser.
`HealthRollbackController` accepts a reporter and is documented as a per-browser last resort, not
the fleet's decision.
