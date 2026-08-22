# HTML Entry + Module Federation Runtime Design

## Objective

Extend Camille so independently deployed sub-apps may use an HTML document as their deployment entry while Module Federation remains the executable runtime composition mechanism.

## Decision

The existing integrated manifest, capability bridge, `MicroAppModule` lifecycle, master kernel, sandbox runtime, and Shadow Root ownership remain authoritative.

The manifest gains two additive fields:

- `entryType: "html"` identifies `entry` as an HTML URL.
- `federation` declares the remote container name, exposed lifecycle module, optional explicit remote-entry URL, container type, share scope, and remote-entry integrity.

Existing local package specifiers and remote ESM module entries keep their current behavior.

## Data flow

```text
validated integrated manifest
  -> origin/runtime/capability checks
  -> verify HTML integrity
  -> fetch HTML as text
  -> parse base, stylesheets, module preloads, marked remote
  -> verify all resolved origins
  -> verify remoteEntry integrity
  -> load script-global or ESM federation container
  -> container.init(shareScope)
  -> container.get(exposedModule)
  -> validate MicroAppModule export
  -> project declared stylesheets into Shadow Root
  -> existing SandboxRuntime lifecycle
```

## HTML contract

The loader never evaluates the HTML document or inserts its body. It processes only:

- the first `<base href>`;
- stylesheet links;
- module-preload links;
- exactly one `<script>` carrying `data-camille-federation` or `data-module-federation`.

Unmarked scripts, inline scripts, handlers, and body markup are ignored.

## Module Federation contract

The loader uses the standard `get`/`init` container protocol. It supports:

- classic script containers exposed on `globalThis[remoteName]`;
- ESM containers returned by dynamic import;
- default or named `microAppModule` lifecycle exports;
- host-provided share scopes or the webpack default share scope when present;
- one initialization per container and share-scope name.

## Security

The runtime fails closed for disallowed origins, missing or invalid integrity, HTML/manifest mismatches, multiple marked containers, unsupported content type, oversized HTML, incompatible runtime/capability versions, or invalid lifecycle exports.

Shadow DOM remains a style boundary, not a hostile-code security boundary. Federated JavaScript is trusted application code constrained through Camille's capability-scoped bridge.

## Compatibility

`IntegratedModuleLoader` dispatches local package entries to `LocalModuleLoader` and HTTPS/HTML entries to `RemoteModuleLoader`. Current React and Vue examples remain local and require no manifest migration.
