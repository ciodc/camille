---
"@camille/master": patch
"@camille/framework-demo": patch
---

Fix the development demo entrypoints.

`pnpm demo` rendered a blank page: the shell's CSP blocks the inline Fast Refresh preamble Vite
injects, and the manual workaround ran too late for eagerly imported component modules. The
preamble is now installed synchronously from a module imported first in the entry.

`pnpm demo:framework` failed to load its catalog because loopback http was permitted only in remote
mode, while both modes are served over it, and because the checked-in manifests referenced
directory names rather than the packages' actual names.
