# Local Microapp Development Design

## Goal

Provide a reusable Camille development configuration for hosts that load remote
microapps from local development servers. A host must be able to run alongside
all of its subapps without copying production bundles into the host's public
directory. The App pilot is the first consumer.

## Scope

Camille-main supplies the generic development catalog and remote-loading policy.
The consuming host supplies its application inventory, ports, framework-specific
development commands, and any generated local assets.

Production manifest validation, integrity verification, and staged immutable
assets are unchanged.

## Architecture

`@camille/host-config` will expose a development-catalog helper. It accepts a
host origin and records containing an application id, a loopback development
origin, and a manifest path. It returns a standard Camille catalog whose
manifest URLs are absolute development-server URLs.

The helper rejects non-loopback HTTP origins unless the caller explicitly opts
into them. It identifies development mode explicitly; it does not infer it from
the hostname. This keeps loopback HTTP out of the production configuration
path.

The existing module loader remains responsible for fetching manifests and
federation entries. Development configuration relaxes only integrity metadata
for mutable HMR assets. Origin allowlisting, manifest schema validation,
capability checks, route registration, and lifecycle isolation remain enforced.

## App Integration

App will add a checked-in `config/camille-dev-apps.json` with one entry for
each enabled App application. Each entry declares its existing Camille app
id, unique loopback port, and manifest endpoint.

A App-only generator will consume that file and write ignored development
catalog and manifest files under the host public directory. Each generated
manifest points its HTML entry and Module Federation `remoteEntry.js` at the
matching subapp server rather than a copied `dist` directory.

Every migrated App application will expose a `serve:camille` command. Its
Vue CLI configuration will use the assigned port, enable HMR, set
`publicPath: "auto"`, and allow the host origin through development CORS
headers. The host runs on port 8092.

Commands:

- `pnpm dev:app:remotes`: launch all enabled App subapp servers in
  parallel.
- `pnpm dev:app:host`: generate the development catalog and serve the host.
- `pnpm dev:app`: launch both groups together.

The existing `build:app`, `build:app-remotes`, and
`prepare:app-remotes` commands remain the production-style staging path.

## Failure Handling

If a configured development server is unavailable, the host displays the
existing Camille remote-load failure state for that application. Other routes
remain available. A malformed dev inventory, duplicate port, duplicate app id,
or non-loopback origin causes the generator to fail before starting the host.

## Verification

Static validation will confirm the 16 unique app ids, ports, and origins;
generated manifest URLs; and the host origin allowlist. Manual local verification
will start all servers, open an user route at `http://localhost:8092`, edit an
user source file, and confirm that the remote updates through its webpack HMR
server without rebuilding or copying host assets.
