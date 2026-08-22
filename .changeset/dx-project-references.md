---
"@camille/schema-core": patch
"@camille/module-loader": patch
"@camille/microapp-runtime": patch
"@camille/microapp-runtime-vue": patch
"@camille/component-registry": patch
---

Packages are now TypeScript project references, so `tsc --build` builds the graph incrementally in
one process and `pnpm dev` watches all of it. Editing a package no longer requires remembering to
rebuild it before dependents can see the change.
