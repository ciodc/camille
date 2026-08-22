import type { ApplicationModuleLoader, RuntimeDiagnostic } from "@camille/runtime";
import { createCamille } from "@camille/runtime";
import { createSandboxedApplicationLoader } from "@camille/runtime/adapters";
import { SandboxRuntime } from "@camille/sandbox-runtime";
import { validateIntegratedManifest, type IntegratedMicroAppManifest } from "@camille/schema-core";
import { IntegratedModuleLoader, LocalModuleLoader, RemoteManifestLoader, RemoteModuleLoader, verifyFetchedIntegrity, type ModuleLoaderOptions, type RemoteTransportPolicy } from "@camille/module-loader";
import type { MicroAppModule } from "@camille/bridge-core";
import { PermissionEngine, type PermissionSubject } from "@camille/permission-engine";
import { CapabilityManager } from "@camille/capability-manager";
import { TopicEventBus } from "@camille/event-bus";
import { NamespacedStateStore } from "@camille/state-bridge";
import { type PersistentKeyValueStore, createPlatformServices } from "@camille/platform-services";

export interface HostCatalogEntry { id: string; enabled?: boolean; manifest: string }
export interface HostCatalog { applications: HostCatalogEntry[] }
export interface HostRouteProjection { appId: string; path: `/${string}`; title: string; permission?: string; visible: boolean }
export interface HostMenuProjection extends HostRouteProjection {}
export interface HostRouterAdapter {
  register(routes: readonly HostRouteProjection[]): void | (() => void);
  navigate(path: string, mode?: "push" | "replace"): void | Promise<void>;
  onChange?(listener: (path: string) => void): () => void;
}
export interface HostMenuAdapter { update(menu: readonly HostMenuProjection[]): void }
export interface HostServicePolicy {
  appId?: string;
  /**
   * Subject the host services act for. Required whenever a durable storage backing is supplied,
   * because a key scoped only by application is shared by every user of the browser.
   */
  subjectId?: string;
  tenantId?: string;
  /** Durable backing for the storage capability. Defaults to memory, which is cleared on reload. */
  storage?: PersistentKeyValueStore;
  httpOrigins?: string[];
  storageNamespaces?: string[];
  config?: Record<string, unknown>;
  flags?: Record<string, boolean>;
  messages?: Record<string, string>;
  notify?(message: string): void;
  dialog?(message: string): Promise<boolean>;
  authorize?(request: { appId: string; capability: string; action: string; resource: string }): void | Promise<void>;
}
export interface HostRuntimeConfig {
  catalog: { url?: string; provider?: () => Promise<HostCatalog>; allowedOrigins: string[]; fetcher?: typeof fetch; timeoutMs?: number; transportPolicy?: RemoteTransportPolicy };
  permissions: { subject: PermissionSubject; subscribe?: (listener: (subject: PermissionSubject) => void) => () => void };
  /**
   * Current tenant, used to partition events and state.
   *
   * Without it every tenant shares one event and state space, so switching tenants without a full
   * reload leaks both. Resolved per scope, so a host that changes tenant does not keep serving the
   * partition captured when the runtime was constructed.
   */
  tenant?: { current(): string | undefined };
  adapters?: { router?: HostRouterAdapter; menu?: HostMenuAdapter; target?(path: `/${string}`): HTMLElement | undefined; services?: HostServicePolicy };
  runtime?: { moduleLoader?: ApplicationModuleLoader; runtimeVersion?: string; sandboxRuntime?: SandboxRuntime; supportedCapabilities?: import("@camille/schema-core").VersionedCapability[] };
  diagnostics?(diagnostic: RuntimeDiagnostic): void;
}
export type HostRuntimeStatus = "idle" | "loading" | "ready" | "mounting" | "mounted" | "denied" | "failed" | "destroyed";
export interface CatalogRefreshResult { manifests: readonly IntegratedMicroAppManifest[]; added: readonly string[]; removed: readonly string[] }
export interface CamilleHostRuntime {
  readonly status: HostRuntimeStatus;
  readonly manifests: readonly IntegratedMicroAppManifest[];
  readonly routes: readonly HostRouteProjection[];
  readonly menu: readonly HostMenuProjection[];
  mount(path: string, target: HTMLElement): Promise<void>;
  leave(path?: string): Promise<void>;
  updatePermissions(subject: PermissionSubject): Promise<void>;
  refreshCatalog(): Promise<CatalogRefreshResult>;
  destroy(): Promise<void>;
}

class HostRuntime implements CamilleHostRuntime {
  private state: HostRuntimeStatus = "idle";
  private liveManifests: IntegratedMicroAppManifest[] = [];
  private liveRoutes: HostRouteProjection[] = [];
  private liveMenu: HostMenuProjection[] = [];
  private controller = createCamille();
  private removeRoutes?: () => void;
  private disposers: Array<() => void> = [];
  private refreshQueue: Promise<unknown> = Promise.resolve();
  private destroyed = false;
  private readonly permissions: PermissionEngine;
  private readonly sandbox: SandboxRuntime;
  private readonly moduleLoader: ApplicationModuleLoader;

  constructor(private readonly config: HostRuntimeConfig) {
    this.moduleLoader = config.runtime?.moduleLoader ?? createDefaultRemoteModuleLoader(config);
    this.permissions = new PermissionEngine(config.permissions.subject);
    const router = config.adapters?.router;
    const route = {
      current: () => ({ path: typeof location === "undefined" ? "/" : location.pathname }),
      replace: async (_identity: { appId: string; instanceId: string }, next: { path: string }) => { await router?.navigate(next.path, "replace"); },
      subscribe: (_identity: { appId: string; instanceId: string }, _listener: (route: { path: string }) => void) => () => undefined
    };
    const manager = new CapabilityManager({
      events: new TopicEventBus(), state: new NamespacedStateStore(),
      navigate: async (_appId, path) => { await router?.navigate(path); }, route,
      canAccess: (permission) => this.permissions.has(permission ?? ""),
      partition: () => config.tenant?.current() ?? config.adapters?.services?.tenantId,
      theme: { colorPrimary: "#315bea", surface: "#ffffff" },
      telemetry: (appId, name, attributes) => this.emit("HOST_CAPABILITY", "capability", `${appId}: ${name}`, false, attributes),
      logger: console,
      services: createPlatformServices({
        appId: config.adapters?.services?.appId ?? "camille-host",
        // Anonymous is a real scope, not a missing one: it keeps signed-out data out of a
        // signed-in subject's namespace rather than silently sharing one bucket.
        subjectId: config.adapters?.services?.subjectId ?? "anonymous",
        ...(config.adapters?.services?.tenantId ? { tenantId: config.adapters.services.tenantId } : {}),
        ...(config.adapters?.services?.storage ? { storage: config.adapters.services.storage } : {}),
        authorize: config.adapters?.services?.authorize ?? (() => { throw new HostConfigError("CAPABILITY_UNAUTHORIZED", "Host service authorization is not configured"); }),
        fetcher: config.catalog.fetcher ?? fetch,
        httpOrigins: config.adapters?.services?.httpOrigins ?? [],
        storageNamespaces: config.adapters?.services?.storageNamespaces ?? ["host"],
        config: config.adapters?.services?.config ?? {}, flags: config.adapters?.services?.flags ?? {}, messages: config.adapters?.services?.messages ?? {},
        notify: config.adapters?.services?.notify,
        dialog: config.adapters?.services?.dialog
      })
    });
    this.sandbox = config.runtime?.sandboxRuntime ?? new SandboxRuntime(manager, undefined, { colorPrimary: "#315bea", surface: "#ffffff" });
    if (config.permissions.subscribe) this.disposers.push(config.permissions.subscribe((subject) => { void this.updatePermissions(subject).catch((cause) => this.emit("HOST_PERMISSION_UPDATE_FAILED", "permissions", cause instanceof Error ? cause.message : String(cause), true, cause)); }));
    if (router?.onChange) this.disposers.push(router.onChange((path) => { const target = config.adapters?.target?.(path as `/${string}`); if (target) void this.mount(path, target).catch((cause) => this.emit("HOST_ROUTE_MOUNT_FAILED", "routing", cause instanceof Error ? cause.message : String(cause), true, cause)); }));
  }

  get status() { return this.state }
  get manifests() { return this.liveManifests }
  get routes() { return this.liveRoutes }
  get menu() { return this.liveMenu }

  async initialize(): Promise<void> { await this.refreshCatalog(); }

  async refreshCatalog(): Promise<CatalogRefreshResult> {
    this.assertAlive();
    return this.enqueue(async () => {
      this.state = "loading";
      try {
        const catalog = await loadCatalog(this.config.catalog);
        const entries = catalog.applications.filter((entry) => entry.enabled !== false);
        const seenIds = new Set<string>(); const seenRoutes = new Set<string>();
        const loader = new RemoteManifestLoader({ allowedOrigins: this.config.catalog.allowedOrigins, fetcher: this.config.catalog.fetcher ?? fetch, timeoutMs: this.config.catalog.timeoutMs, transportPolicy: this.config.catalog.transportPolicy, validate: validateIntegratedManifest });
        const manifests: IntegratedMicroAppManifest[] = [];
        for (const entry of entries) {
          if (seenIds.has(entry.id)) throw new HostConfigError("CATALOG_DUPLICATE_ID", `Duplicate catalog application ${entry.id}`);
          seenIds.add(entry.id);
          const manifest = await loader.load(resolveUrl(entry.manifest));
          if (manifest.id !== entry.id) throw new HostConfigError("MANIFEST_ID_MISMATCH", `Catalog ${entry.id} resolved manifest ${manifest.id}`);
          for (const route of manifest.routes) { if (seenRoutes.has(route.path)) throw new HostConfigError("ROUTE_DUPLICATE", `Duplicate route ${route.path}`); seenRoutes.add(route.path); }
          manifests.push(manifest);
        }
        const oldIds = new Set(this.liveManifests.map((manifest) => manifest.id));
        const next = await this.createController(manifests);
        const old = this.controller;
        const nextRoutes = manifests.flatMap((manifest) => manifest.routes.map((route) => ({ appId: manifest.id, path: route.path, title: route.title, permission: route.permission, visible: this.permissions.has(route.permission ?? "") })));
        const nextMenu = nextRoutes.map((route) => ({ ...route }));
        const previousRoutes = this.liveRoutes;
        const removePreviousRoutes = this.removeRoutes;
        let removeNextRoutes: (() => void) | undefined;
        try {
          removePreviousRoutes?.();
          const registered = this.config.adapters?.router?.register(nextRoutes);
          removeNextRoutes = typeof registered === "function" ? registered : undefined;
          await old.destroy();
        } catch (cause) {
          removeNextRoutes?.();
          const restored = previousRoutes.length ? this.config.adapters?.router?.register(previousRoutes) : undefined;
          this.removeRoutes = typeof restored === "function" ? restored : undefined;
          await next.destroy();
          throw cause;
        }
        this.controller = next;
        this.liveManifests = manifests;
        this.liveRoutes = nextRoutes;
        this.liveMenu = nextMenu;
        this.removeRoutes = removeNextRoutes;
        this.config.adapters?.menu?.update(nextMenu);
        this.state = "ready";
        this.emit("HOST_CATALOG_READY", "catalog", `Loaded ${manifests.length} enabled manifests`, false);
        return { manifests, added: manifests.filter((manifest) => !oldIds.has(manifest.id)).map((manifest) => manifest.id), removed: [...oldIds].filter((id) => !manifests.some((manifest) => manifest.id === id)) };
      } catch (cause) { this.state = "failed"; this.emit("HOST_CATALOG_FAILED", "catalog", cause instanceof Error ? cause.message : String(cause), true, cause); throw cause; }
    });
  }

  async mount(path: string, target: HTMLElement): Promise<void> { this.assertAlive(); this.state = "mounting"; try { await this.controller.mount(path, target); this.state = "mounted"; } catch (cause) { this.state = "denied"; throw cause; } }
  async leave(path?: string): Promise<void> { this.assertAlive(); await this.controller.leave(path); this.state = "ready"; }
  async updatePermissions(subject: PermissionSubject): Promise<void> { this.assertAlive(); this.permissions.replaceSubject(subject); this.liveRoutes = this.liveRoutes.map((route) => ({ ...route, visible: this.permissions.has(route.permission ?? "") })); this.liveMenu = this.liveRoutes.map((route) => ({ ...route })); this.config.adapters?.menu?.update(this.liveMenu); await this.controller.updatePermissions(subject); }
  async destroy(): Promise<void> { if (this.destroyed) return; this.destroyed = true; for (const dispose of this.disposers.splice(0)) dispose(); this.removeRoutes?.(); await this.controller.destroy(); this.liveManifests = []; this.liveRoutes = []; this.liveMenu = []; this.state = "destroyed"; }

  private async createController(manifests: readonly IntegratedMicroAppManifest[]) {
    const loader = createSandboxedApplicationLoader(this.moduleLoader, this.sandbox);
    const controller = createCamille({ permissions: this.permissions, moduleLoader: loader, supportedCapabilities: this.config.runtime?.supportedCapabilities, target: (path) => this.config.adapters?.target?.(path), diagnostics: this.config.diagnostics });
    try {
      for (const manifest of manifests) await controller.registerApp(manifest);
      return controller;
    } catch (cause) {
      await controller.destroy();
      throw cause;
    }
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> { const next = this.refreshQueue.then(operation, operation); this.refreshQueue = next.then(() => undefined, () => undefined); return next; }
  private assertAlive() { if (this.destroyed) throw new HostConfigError("HOST_RUNTIME_DESTROYED", "Host runtime has been destroyed"); }
  private emit(code: string, stage: string, message: string, retryable: boolean, cause?: unknown) { this.config.diagnostics?.({ code, stage, retryable, timestamp: new Date().toISOString(), message, cause }); }
}

export class HostConfigError extends Error { constructor(readonly code: string, message: string) { super(`${code}: ${message}`); this.name = "HostConfigError"; } }
export async function createHostRuntime(config: HostRuntimeConfig): Promise<CamilleHostRuntime> {
  const runtime = new HostRuntime(config);
  try { await runtime.initialize(); return runtime; }
  catch (cause) { await runtime.destroy(); throw cause; }
}

export {
  createDevelopmentCatalog,
  DevelopmentConfigError,
  type DevelopmentCatalogEntry,
  type DevelopmentCatalogOptions,
  type DevelopmentCatalogResult,
} from "./development.js";

export function createIntegratedModuleLoader(options: {
  localModules: Readonly<Record<string, () => Promise<MicroAppModule>>>;
  runtimeVersion?: string;
  importer?(url: string, signal: AbortSignal): Promise<unknown>;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  allowedOrigins?: readonly string[];
  transportPolicy?: RemoteTransportPolicy;
}): ApplicationModuleLoader {
  const fetcher = options.fetcher ?? fetch;
  const remoteOptions: ModuleLoaderOptions = {
    runtimeVersion: options.runtimeVersion ?? "1.0.0",
    importer: options.importer ?? ((url, _signal) => import(/* @vite-ignore */ url)),
    verifyIntegrity: (url, integrity, signal) => verifyFetchedIntegrity(url, integrity, signal, fetcher),
    fetcher,
    timeoutMs: options.timeoutMs,
    allowedOrigins: options.allowedOrigins,
    transportPolicy: options.transportPolicy
  };
  return new IntegratedModuleLoader(new LocalModuleLoader(options.localModules), new RemoteModuleLoader(remoteOptions));
}

async function loadCatalog(config: HostRuntimeConfig["catalog"]): Promise<HostCatalog> {
  const value = config.provider ? await config.provider() : await fetchCatalog(config);
  if (!value || typeof value !== "object" || !Array.isArray((value as HostCatalog).applications)) throw new HostConfigError("CATALOG_INVALID", "Catalog applications must be an array");
  const ids = new Set<string>();
  for (const entry of (value as HostCatalog).applications) {
    if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(entry.id) || typeof entry.manifest !== "string" || entry.manifest.trim() === "") throw new HostConfigError("CATALOG_INVALID_ENTRY", "Each catalog entry requires a valid id and manifest URL");
    if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") throw new HostConfigError("CATALOG_INVALID_ENTRY", `Catalog entry ${entry.id} enabled must be boolean`);
    if (ids.has(entry.id)) throw new HostConfigError("CATALOG_DUPLICATE_ID", `Duplicate catalog application ${entry.id}`);
    ids.add(entry.id);
  }
  return value as HostCatalog;
}
async function fetchCatalog(config: HostRuntimeConfig["catalog"]): Promise<HostCatalog> {
  if (!config.url) throw new HostConfigError("CATALOG_PROVIDER_UNCONFIGURED", "catalog.url or catalog.provider is required");
  const url = new URL(config.url, typeof location === "undefined" ? "https://camille.invalid" : location.origin);
  if (!config.allowedOrigins.includes(url.origin)) throw new HostConfigError("CATALOG_ORIGIN_NOT_ALLOWED", `Catalog origin is not allowed: ${url.origin}`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new HostConfigError("CATALOG_FETCH_TIMEOUT", `Catalog request timed out after ${config.timeoutMs ?? 5000}ms`)), config.timeoutMs ?? 5000);
  try {
    const response = await (config.fetcher ?? fetch).call(globalThis, url, { signal: controller.signal, credentials: "omit", redirect: "error", headers: { accept: "application/json" } });
    if (!response.ok) throw new HostConfigError("CATALOG_FETCH_FAILED", `Catalog request failed: ${response.status}`);
    return await response.json() as HostCatalog;
  } finally { clearTimeout(timeout); }
}
function createDefaultRemoteModuleLoader(config: HostRuntimeConfig): ApplicationModuleLoader {
  const fetcher = config.catalog.fetcher ?? fetch;
  const remote = new RemoteModuleLoader({ runtimeVersion: config.runtime?.runtimeVersion ?? "1.0.0", importer: (url, _signal) => import(/* @vite-ignore */ url), verifyIntegrity: (url, integrity, signal) => verifyFetchedIntegrity(url, integrity, signal, fetcher), fetcher, timeoutMs: config.catalog.timeoutMs, allowedOrigins: config.catalog.allowedOrigins, transportPolicy: config.catalog.transportPolicy });
  return { load: (manifest, signal) => remote.load(manifest, signal) };
}
function resolveUrl(url: string): string { return new URL(url, typeof location === "undefined" ? "https://camille.invalid" : location.origin).href; }
