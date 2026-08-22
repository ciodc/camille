# Universal Camille Dev Tools Design

## Goal

Make `@camille/dev-tools` framework-neutral while preserving the existing
local-development and independent-production-build workflows for current
Vue-oriented consumers.

## Scope

The package remains responsible for process orchestration, generated ports,
catalog and manifest generation, local-cache lifecycle, and release-artifact
validation. Consuming projects remain responsible for framework startup,
configuration validation, and framework-specific environment aliases.

## Portable development contract

Every host and live application process receives these generic environment
variables:

- `CAMILLE_DEVELOPMENT=true`
- `CAMILLE_DEV_PORT` for a live application
- `CAMILLE_HOST_ORIGIN`
- `CAMILLE_CATALOG_URL` for the host

Development configuration may declare `environment` maps on the host and
applications. Those values are merged after the generic contract and may
provide compatibility aliases such as `VUE_APP_CAMILLE_CATALOG_URL` or
`VITE_CAMILLE_CATALOG_URL`. Values can reference the generic variables using
`${NAME}` substitution. No framework names or configuration-file paths belong
in the generic package.

The host configuration gains optional `source` and `publicDirectory` fields.
They default to the current `apps/<host-id>` and `public` convention, so the
generated development catalog can live in any host layout without breaking
existing consumers.

## Application contract

Application identifiers use the production-safe identifier grammar before they
are used in pnpm filters, cache paths, staging paths, or generated URLs.
Applications may supply an optional `checkScript`; `check-configs` runs those
scripts with the portable development contract instead of loading
`vue.config.js`. Projects without a check script still receive structural
configuration validation.

Development manifests preserve the source manifest's declared
`federation.remoteEntry` filename. Cache validation and cache artifact checks
use that declared relative filename rather than assuming `remoteEntry.js`.

## Reliability and release contracts

Readiness polling bounds every HTTP request by the remaining startup deadline.
Queued background cache work is promoted when an interactive route requests
the same application, while duplicate requests still share one build.

The cache fingerprint includes the configured build script, optional declared
input files, and optional declared environment-variable values in addition to
the existing source, lockfile, and linked-workspace inputs. This keeps cache
reuse deterministic and gives projects an explicit escape hatch for external
toolchain configuration.

Production catalog generation validates each normalized release manifest with
the schema-core integrated-manifest validator before it writes a release
artifact.

## Testing and compatibility

`@camille/dev-tools` exposes a package test command that compiles its
dependencies and runs Node tests. New regression tests cover readiness timeout,
unsafe IDs, cache-priority promotion, declared fingerprint inputs,
framework-neutral configuration, non-default remote entry names, and rejected
invalid production manifests.

Existing Vue projects remain compatible through defaults and explicit
environment aliases in their configuration. The CLI command names remain
unchanged.
