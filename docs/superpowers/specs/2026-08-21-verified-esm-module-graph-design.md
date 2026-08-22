# Verified ESM Module Graph Design

## Goal

Execute integrity-protected, code-split ESM MicroApps from their original HTTPS URLs so relative imports retain a valid base URL and every executable module is covered by declared integrity metadata.

## Contract

`IntegratedMicroAppManifest` gains an optional `moduleIntegrity` object whose keys are module URLs relative to `entry` or absolute HTTPS URLs and whose values are existing `IntegrityMetadata` objects. For a production `entryType: "module"` load, `integrity` continues to identify the entry bytes and `moduleIntegrity` identifies every imported JavaScript module in the reachable graph.

The entry does not need to be duplicated in `moduleIntegrity`; the loader normalizes both fields into one absolute-URL integrity map. Duplicate normalized URLs with different digests are rejected.

## Production generation

For a source manifest with `entryType: "module"`, `entry` is a relative file inside the application's `dist` directory. `@camille/dev-tools` starts from that file, parses ESM import records with `es-module-lexer`, resolves static relative imports, and walks the reachable graph. Each reachable module is hashed with SHA-384 and emitted into the normalized manifest:

- `entry` becomes the absolute asset URL.
- `integrity` contains the entry digest.
- `moduleIntegrity` contains each non-entry module keyed by its asset URL relative to the entry.

The generator rejects bare specifiers, non-JavaScript URL schemes, imports that escape `dist`, missing files, and non-literal dynamic imports. These cases cannot form a closed verifiable deployment graph.

Classic-script HTML-entry Module Federation generation remains unchanged. For an ESM federation container, the same graph generator starts at `federation.remoteEntry` and writes descendant digests to `federation.moduleIntegrity`.

## Runtime loading

For required-integrity module loads, the loader:

1. Requires the entry digest and a closed graph declaration when the entry imports other modules.
2. Fetches each declared module once for graph validation, verifies its digest, parses its imports, and requires every reachable dependency to exist in the normalized map.
3. Rejects undeclared dependencies, computed dynamic imports, disallowed origins, and graph entries not reachable from the entry.
4. Installs the normalized `integrity` map into a Camille-owned `es-module-shims` runtime configured for shim mode, enforced integrity, and no native passthrough.
5. Imports the original entry URL through that verified runtime.

The verified runtime therefore resolves relative imports against the original HTTPS module URL and enforces SRI on the entry and descendants. The validation fetch cannot create a verification/execution gap because the execution fetch is independently checked by the enforced runtime.

`entryExecution` and its `trusted-url` escape hatch are removed. The blob executor is removed because it changes the module base URL. When the host explicitly configures integrity as optional, the loader imports the original URL directly and does not require a module graph.

An HTML entry whose federation `remoteType` is `module` uses the same verified graph executor for its container. A classic-script container continues to use native `script.integrity` for its remote entry.

Integrity-map installation is represented by an injectable `installModuleIntegrity` option for deterministic tests. Its browser default initializes the Camille-owned shim before the first import and fails closed outside a document or when an unowned shim already exists.

## Lifecycle and conflicts

Integrity maps are document-scoped and cannot be removed after processing. The loader deduplicates installed URL/digest pairs globally and rejects attempts to assign a different digest to an already installed URL. Production asset URLs must therefore be immutable and versioned. Cache invalidation removes Camille's module namespace cache but does not attempt to mutate the verified runtime's map state.

## Verification

- Schema tests accept valid maps and reject malformed metadata and HTML-entry misuse.
- Loader tests prove original-URL import, complete-graph enforcement, computed-import rejection, origin enforcement, and integrity-map conflicts.
- Dev-tools tests prove recursive graph hashing and failure for imports that escape output or cannot be enumerated.
- Focused package tests and typechecks run before the repository-wide verification suite.
