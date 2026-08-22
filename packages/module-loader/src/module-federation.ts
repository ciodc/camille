import type { MicroAppModule } from "@camille/bridge-core";
import type { FederationRemoteType, IntegrityMetadata } from "@camille/schema-core";

export interface FederationContainer {
  init(shareScope: Record<string, unknown>): void | Promise<void>;
  get(module: string): Promise<() => unknown>;
}

export interface FederationRemoteRequest {
  remoteName: string;
  remoteEntry: string;
  remoteType: FederationRemoteType;
  exposedModule: string;
  shareScope: string;
  integrity?: IntegrityMetadata;
}

export interface FederationRuntimeOptions {
  importer(url: string, signal: AbortSignal): Promise<unknown>;
  scriptLoader?: (url: string, remoteName: string, integrity: IntegrityMetadata | undefined, signal: AbortSignal) => Promise<void>;
  shareScopeProvider?: (name: string) => Promise<Record<string, unknown>>;
}

type FederationGlobal = Record<string, unknown> & {
  __webpack_init_sharing__?: (scope: string) => void | Promise<void>;
  __webpack_share_scopes__?: Record<string, Record<string, unknown>>;
};

const initializedScopes = new WeakMap<FederationContainer, Set<string>>();

function isContainer(value: unknown): value is FederationContainer {
  return typeof value === "object" && value !== null
    && typeof (value as FederationContainer).init === "function"
    && typeof (value as FederationContainer).get === "function";
}

export function isMicroAppModule(value: unknown): value is MicroAppModule {
  return typeof value === "object" && value !== null
    && typeof (value as MicroAppModule).mount === "function"
    && typeof (value as MicroAppModule).unmount === "function";
}

function containerFromNamespace(namespace: unknown, remoteName: string): FederationContainer | undefined {
  if (isContainer(namespace)) return namespace;
  if (typeof namespace !== "object" || namespace === null) return undefined;
  const record = namespace as Record<string, unknown>;
  if (isContainer(record.default)) return record.default;
  if (isContainer(record[remoteName])) return record[remoteName];
  return undefined;
}

export async function defaultFederationScriptLoader(
  url: string,
  remoteName: string,
  integrity: IntegrityMetadata | undefined,
  signal: AbortSignal
): Promise<void> {
  if (isContainer((globalThis as FederationGlobal)[remoteName])) return;
  if (typeof document === "undefined") throw new Error(`Cannot load script remote ${remoteName} outside a browser`);
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.async = true;
    script.src = url;
    script.dataset.camilleFederationRuntime = remoteName;
    if (integrity) {
      script.integrity = `${integrity.algorithm}-${integrity.digest}`;
      script.crossOrigin = "anonymous";
    }
    const cleanup = () => {
      script.onload = null;
      script.onerror = null;
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      script.remove();
      reject(signal.reason ?? new Error(`Loading federation remote ${remoteName} was aborted`));
    };
    script.onload = () => { cleanup(); resolve(); };
    script.onerror = () => { cleanup(); script.remove(); reject(new Error(`Unable to load federation remote ${remoteName} from ${url}`)); };
    if (signal.aborted) onAbort();
    else {
      signal.addEventListener("abort", onAbort, { once: true });
      document.head.appendChild(script);
    }
  });
}

async function defaultShareScope(name: string): Promise<Record<string, unknown>> {
  const runtime = globalThis as FederationGlobal;
  await runtime.__webpack_init_sharing__?.(name);
  return runtime.__webpack_share_scopes__?.[name] ?? {};
}

export async function loadFederatedMicroApp(
  request: FederationRemoteRequest,
  options: FederationRuntimeOptions,
  signal: AbortSignal
): Promise<MicroAppModule> {
  let container: FederationContainer | undefined;
  if (request.remoteType === "module") {
    const namespace = await options.importer(request.remoteEntry, signal);
    container = containerFromNamespace(namespace, request.remoteName);
  } else {
    await (options.scriptLoader ?? defaultFederationScriptLoader)(request.remoteEntry, request.remoteName, request.integrity, signal);
    container = containerFromNamespace((globalThis as FederationGlobal)[request.remoteName], request.remoteName);
  }
  if (!container) throw new Error(`Module Federation container "${request.remoteName}" was not found`);

  const shareScope = await (options.shareScopeProvider ?? defaultShareScope)(request.shareScope);
  let scopes = initializedScopes.get(container);
  if (!scopes) initializedScopes.set(container, scopes = new Set());
  if (!scopes.has(request.shareScope)) {
    await container.init(shareScope);
    scopes.add(request.shareScope);
  }
  const factory = await container.get(request.exposedModule);
  if (typeof factory !== "function") throw new Error(`Federated module ${request.exposedModule} did not return a factory`);
  const namespace = await factory();
  const candidate = typeof namespace === "object" && namespace !== null
    ? ((namespace as Record<string, unknown>).default ?? (namespace as Record<string, unknown>).microAppModule ?? namespace)
    : namespace;
  if (!isMicroAppModule(candidate)) throw new Error(`Federated module ${request.exposedModule} does not export a MicroAppModule`);
  return candidate;
}