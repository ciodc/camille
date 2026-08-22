# Framework Demo Dual-Mode Design

## Goal

Keep the existing framework demo as the fastest in-process host-config walkthrough while adding a real remote-development mode driven by `@camille/dev-tools`.

## Modes

### Integrated mode

`pnpm dev:framework` continues to start the host and both framework-local subapp servers. The host loads package-exported `MicroAppModule` adapters directly, using the checked-in catalog under `apps/framework-demo/public`. This mode remains the smallest example of a React host mounting React and Vue content through the same bridge contract.

### Remote mode

`pnpm dev:framework:remote` invokes `camille-dev all` with configuration in `config/camille-dev-apps.json`. The tool starts one selected live remote and hosts the other app from its generated artifact cache. The host receives its generated catalog at `/camille-dev-catalog.json` through `VITE_CAMILLE_CATALOG_URL` and uses a remote-capable module loader.

Both subapps build Vite federation remotes that expose their existing microapp adapters. Their source `camille.manifest.json` files describe the shared adapter contract and federation output. This mode uses one shared `CAMILLE_*` environment contract with Vite aliases only at the Vite boundary.

## Constraints

- The host remains the owner of catalog loading, routes, history, menu projection, and mounting targets.
- Subapps remain content-focused and only export `MicroAppModule` adapters.
- Integrated mode must not depend on generated cache files or a remote server.
- Remote mode must prove both a live HMR application and a cached remote from the same host catalog.
- The demo uses loopback-only development origins and no credentials.
- Production build metadata stays valid for `camille-dev check-production` and `generate-catalog`.

## Deliverables

1. Add Module Federation output and source manifests for the React and Vue demo subapps.
2. Add a host loader selection driven by the generated development catalog URL while retaining local adapters for the checked-in catalog.
3. Add development and production catalog config files plus root scripts for remote development, validation, production remote builds, catalog generation, and checks.
4. Update the framework-demo README with exact commands and a concise mode comparison.
5. Add focused tests for mode selection and config/production validation, then run the affected builds and tests.
