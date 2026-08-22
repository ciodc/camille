# Dev Tools Maintainability Design

## Goal

Make `@camille/dev-tools` easier to operate and extend without changing its framework-neutral environment contract, generated-port behavior, or mixed live/cache mode.

## Scope

### Configuration ownership

Production metadata remains in `config/camille-apps.json`; development execution settings remain in `config/camille-dev-apps.json`. Loading validates a one-to-one relationship between enabled production applications and development applications, rejecting duplicate production IDs, missing development entries, and development entries without enabled production metadata. This makes the join deliberate and diagnostic while retaining separate ownership boundaries.

### CLI boundary

`src/cli.ts` owns command parsing, help text, command dispatch, and command implementations. It uses `node:util.parseArgs` with command-specific option validation, supporting both `--flag value` and `--flag=value`. The executable bin becomes a thin call into the compiled CLI. Command parsing is tested through the compiled public module rather than by importing the executable.

### Development lifecycle

The orchestration entry point is composed from named helpers: selecting live/inactive apps, preparing fingerprints/cache state, starting the cache gateway, starting live applications, publishing the catalog, and registering session lifecycle. Signal handlers have explicit cleanup in `finally`, preventing listener accumulation for repeated invocations in one process.

### Developer experience

Documentation leads with `camille-dev all` as the all-live, no-cache starting command. Selected-app/cache commands remain documented as an optimization for larger workspaces. The package test removes the exact-script meta-test and adds behavioral unit coverage for the config join, CLI parsing, and signal registration cleanup. The existing compiled Node-test suite remains the integration tier; a test-runner or TypeScript-build-system migration is out of scope.

## Acceptance Criteria

1. Invalid config joins fail with an attributable error before subprocesses start.
2. CLI commands expose help, reject unknown flags, and support equals-form flags.
3. Repeated development sessions do not leave SIGINT/SIGTERM listeners registered.
4. Existing command behavior and cache semantics remain covered by the dev-tools test suite.
5. Documentation presents all-live development before cached selected-app development.
