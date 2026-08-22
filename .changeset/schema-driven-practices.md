---
"@camille/schema-core": minor
"@camille/microapp-router": minor
"@camille/microapp-runtime": minor
"@camille/microapp-runtime-vue": minor
"@camille/data-engine": minor
"@camille/module-loader": minor
---

Complete the schema-driven practices from the architecture review.

Schemas now travel on the module control plane: one catalog record carries both the manifest and the
schema for a version, under one signature, so a schema publish is canaried and rolled back by the
mechanism that governs code. Schema bytes are verified against the catalog digest before parse.

Data sources may declare param and result contracts plus caching metadata. Both renderers wrap every
node in an error boundary, resolve `*Key` props through a host message resolver, and key telemetry to
`schemaId`, `schemaVersion` and `nodeId`. Presentational schema objects accept a namespaced `ext` bag
so additive changes stop being breaking; security-relevant objects stay closed.

`diffSchemas` classifies a change as additive, behavioral or breaking so a breaking change cannot ride
a patch channel.
