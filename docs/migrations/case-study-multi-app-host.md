# Case Study: Replacing a Multi-App Host Runtime

An enterprise Vue host managed navigation, sidebar permissions, session state, and a shared viewport for sixteen independently released Vue applications. The existing loader encoded registrations in host source, relied on hash-based child routing, injected a public path at runtime, and broadcast session changes through a global state object.

## Approach

The migration used five reviewable stages:

1. Introduce a central catalog, generic artifact preparer, shared Vue adapter, and multi-manifest host registry.
2. Convert the first operational group and validate the lifecycle pattern.
3. Convert data-heavy applications and document framework-neutral mappings.
4. Convert the remaining applications and the final content-management remote.
5. Enable all manifests, remove duplicate static routes and the old runtime bootstrap, and build the visible host with the original sidebar and viewport.

Each application snapshot was copied from a recorded source revision without Git history or build output. The raw snapshots formed a copy-only checkpoint; all integration edits remained a separate review delta.

## Resulting ownership

The host retained the visible shell, browser history, sidebar hierarchy, permission evaluation, session namespace, and `#subapp-viewport`. A generated catalog identified enabled manifests. Each remote owned its Vue app, memory router, chunks, and lifecycle adapter. Route titles and permission identifiers were generated from the host’s existing metadata so navigation behavior did not require a second registration list.

Remote preparation copied immutable build output, calculated integrity digests for HTML and federation entry files, and emitted environment-specific manifests. The host loaded every validated manifest, rejected duplicate application IDs and route paths, registered exact pages through the runtime controller, and cached modules independently from mounted instances.

## Gaps discovered

- A legacy dependency required pinning to its lockfile-compatible release and running its documented postinstall before bundling.
- Several applications emitted old Sass selector and bundle-size warnings; these were recorded as application maintenance, not runtime failures.
- A retained build directory still contained obsolete runtime globals and was removed from the migrated source tree.
- Route and permission metadata had drifted across router, sidebar, and permission files; catalog generation made conflicts visible.
- Legacy framework externals initially compiled as free Webpack variables. The integrated build now emits explicit window lookups, and artifact validation rejects unresolved external-module identifiers before publication.

## Validation

The pilot intentionally used build and static validation rather than test suites. Every remote produced its federation entry, the entries were checked for unresolved browser externals, the preparer generated all manifests and artifacts, the host compiled with the complete catalog, exact route ownership was checked for duplicates, and the original source repositories remained unchanged. The final review state contained one explicit copy checkpoint and uncommitted migration changes for inspection.
