# Camille Framework Demo

This application is the smallest runnable example of Camille acting as a complete microapp framework through the framework-neutral `@camille/host-config` factory.

## Start the integrated host

```bash
pnpm dev:framework:host
```

Open `http://127.0.0.1:4175/demo/users`.

## Start all local development processes

```bash
pnpm dev:framework
```

This starts:

- host: `http://127.0.0.1:4175`
- React standalone subapp: `http://127.0.0.1:4176`
- Vue standalone subapp: `http://127.0.0.1:4177`

Framework teams may run their application independently:

```bash
pnpm dev:framework:react
pnpm dev:framework:vue
```

## Start remote development through Camille dev-tools

```bash
pnpm dev:framework:remote
```

This starts the React remote with HMR on an allocated loopback port, serves the Vue remote from the local validated cache, and injects `/camille-dev-catalog.json` into the host. Use `pnpm dev:framework:remote:all` when both remotes should be live without the cache gateway.

The subapps use `@camille/dev-tools/vite` to generate their remote entry. React Refresh is declared once in `config/camille-dev-apps.json` with `"reactRefresh": true`; the Vue remote keeps the default `false`.

Validate the remote configuration and production artifacts with:

```bash
pnpm check:framework-demo:remote
pnpm build:framework-demo:remotes
pnpm generate:framework-demo:catalog
pnpm check:framework-demo:production
```

## Demonstrated behavior

1. The host loads the enabled entries from `/camille-catalog.json` and validates each integrated manifest.
2. `createHostRuntime` projects authorized routes/menu records and owns controller registration, permissions, lifecycle, and destruction.
3. `IntegratedModuleLoader` resolves local `MicroAppModule` adapters and `SandboxRuntime` mounts each application into its own Shadow Root.
4. React publishes an user-selection event and shared state.
5. Vue reads that state and subscribes to future selection events.
6. Navigation is delegated through a framework-neutral router adapter.
7. The inspector displays the catalog, projected routes, and host status.
8. The `Declarative schema` tab loads and renders a validated component tree without executing page-supplied JavaScript; its registered `pro-*` nodes map JSON props to Ant Design Pro components.

See [`docs/getting-started-as-a-microapp-framework.md`](../../docs/getting-started-as-a-microapp-framework.md) for the complete guide.
