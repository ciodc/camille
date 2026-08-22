---
"@camille/schema-core": minor
"@camille/component-registry": minor
"@camille/microapp-runtime": minor
"@camille/microapp-runtime-vue": minor
"@camille/data-engine": minor
"@camille/module-loader": patch
---

Add build-time symbol resolution and per-component prop contracts.

`linkSchema` resolves component types, data-source names and permissions against a host registry,
turning "valid JSON, unknown component type at render" into a build failure. Its first run against
the example schemas found three component types no host registered.

`ComponentRegistry` registrations may now declare a props validator and URL-bearing props. Both
renderers validate props before the component receives them, which is where `javascript:` is kept
out of an href. `ComponentRegistry.types()` and `DataSourceRegistry.names()` let a host emit its
registry rather than maintaining it by hand.

`RemoteManifestLoader` now caps the manifest response and checks its declared content type.
