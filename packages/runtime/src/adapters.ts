import type { EmbeddedRouteState, HostBridge, MicroAppManifest, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import type { RemotePageModule } from "@camille/contracts";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import type { SandboxRuntime, SandboxInstance } from "@camille/sandbox-runtime";
import type { ApplicationModuleLoader, RemotePageEntry, RemotePageLoader } from "./index.js";

export interface IntegratedApplicationLoader { load(manifest: IntegratedMicroAppManifest, signal?: AbortSignal): Promise<MicroAppModule> }

export function toRuntimeManifest(manifest: IntegratedMicroAppManifest): MicroAppManifest {
  return {
    id: manifest.id, version: manifest.version, entry: manifest.entry, framework: manifest.framework, routes: manifest.routes,
    capabilities: manifest.capabilities.map(({ name }) => name),
    events: { publish: manifest.events?.publish?.map(({ topic }) => topic), subscribe: manifest.events?.subscribe?.map(({ topic }) => topic) },
    state: manifest.state, cachePolicy: manifest.cachePolicy, isolation: manifest.isolation?.mode, instancePolicy: manifest.instancePolicy
  };
}

export interface EmbeddedRouterAdapter {
  currentRoute: { value: { path: string; query?: Record<string, unknown>; hash?: string } };
  replace(route: EmbeddedRouteState): void | Promise<void>;
  afterEach(listener: (route: { path: string; query?: Record<string, unknown>; hash?: string }) => void | Promise<void>): () => void;
}

const normalizeEmbeddedRoute = (route: { path: string; query?: Record<string, unknown>; hash?: string }): EmbeddedRouteState => ({
  path: route.path,
  query: Object.fromEntries(Object.entries(route.query ?? {}).filter(([, value]) => value !== undefined && value !== null).map(([key, value]) => [key, Array.isArray(value) ? value.map(String).join(",") : String(value)]).sort(([left], [right]) => String(left).localeCompare(String(right)))),
  hash: route.hash ?? ""
});

const sameEmbeddedRoute = (left: EmbeddedRouteState, right: EmbeddedRouteState) => left.path === right.path && (left.hash ?? "") === (right.hash ?? "") && JSON.stringify(left.query ?? {}) === JSON.stringify(right.query ?? {});

/** Synchronize a framework router with Camille's declared route capability. */
export async function createEmbeddedRouteSynchronizer(options: { router: EmbeddedRouterAdapter; bridge: Pick<HostBridge, "route" | "logger">; normalize?(route: { path: string; query?: Record<string, unknown>; hash?: string }): EmbeddedRouteState }): Promise<() => void> {
  const route = options.bridge.route;
  if (!route) return () => undefined;
  const normalize = options.normalize ?? normalizeEmbeddedRoute;
  let disposed = false; let applyingHostRoute = false; let queue = Promise.resolve();
  const report = (error: unknown) => options.bridge.logger?.error("Camille route synchronization failed", { error: error instanceof Error ? error.message : String(error) });
  const enqueue = (work: () => void | Promise<void>) => { queue = queue.then(work, work).catch(report); return queue; };
  const applyHostRoute = (next: EmbeddedRouteState) => enqueue(async () => {
    if (disposed || sameEmbeddedRoute(normalize(options.router.currentRoute.value), next)) return;
    applyingHostRoute = true; try { await options.router.replace(next); } finally { applyingHostRoute = false; }
  });
  await applyHostRoute(route.current());
  const unsubscribe = route.subscribe((next) => void applyHostRoute(next));
  const removeAfterEach = options.router.afterEach((next) => enqueue(async () => {
    const current = normalize(next);
    if (disposed || applyingHostRoute || sameEmbeddedRoute(route.current(), current)) return;
    await route.replace(current);
  }));
  return () => { if (disposed) return; disposed = true; unsubscribe(); removeAfterEach(); };
}

export function createSandboxedApplicationLoader(loader: IntegratedApplicationLoader, sandbox: SandboxRuntime): ApplicationModuleLoader {
  return {
    async load(manifest, signal) {
      const loaded = await loader.load(manifest, signal);
      const runtimeManifest = toRuntimeManifest(manifest);
      let instance: SandboxInstance | undefined;
      return {
        async mount(context: MicroAppMountContext) { instance = await sandbox.mount(runtimeManifest, loaded, context.target, context.instanceId); },
        async activate() { if (!instance) throw new Error(`Sandbox instance for ${manifest.id} is not mounted`); await instance.activate(); },
        async deactivate() { if (instance) await instance.deactivate(); },
        async suspend() { if (instance) await instance.suspend(); },
        async resume() { if (instance) await instance.resume(); },
        async snapshot() { return instance?.snapshot(); },
        async restore(state) { if (instance) await instance.restore(state); },
        async unmount() { if (instance) { await instance.unmount(); instance = undefined; } }
      };
    }
  };
}

export interface VerifiedPageImportRequest { url: string; bytes: Uint8Array; exportName: string; signal: AbortSignal }
export interface VerifiedRemotePageLoaderOptions {
  allowedOrigins: readonly string[];
  fetcher?: typeof fetch;
  importModule?(request: VerifiedPageImportRequest): Promise<RemotePageModule>;
  projectStyles?(styles: readonly { url: string; css: string }[], target: HTMLElement): () => void;
  maxScriptBytes?: number;
  maxStyleBytes?: number;
}

export class VerifiedRemotePageLoader implements RemotePageLoader {
  constructor(private readonly options: VerifiedRemotePageLoaderOptions) {}

  async load(entry: RemotePageEntry, externalSignal?: AbortSignal): Promise<RemotePageModule> {
    const controller = new AbortController();
    const abort = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener("abort", abort, { once: true });
    try {
      const scriptUrl = this.allowed(entry.script, "Remote page script");
      const scriptBytes = await this.fetchVerified(scriptUrl, entry.integrity.script, controller.signal, this.options.maxScriptBytes ?? 5 * 1024 * 1024);
      const styles = await Promise.all((entry.styles ?? []).map(async (style) => {
        const url = this.allowed(style, "Remote page stylesheet");
        const integrity = entry.integrity.styles?.[style];
        if (!integrity) throw new Error(`Remote page stylesheet integrity is missing for ${style}`);
        const bytes = await this.fetchVerified(url, integrity, controller.signal, this.options.maxStyleBytes ?? 1024 * 1024);
        return { url, css: new TextDecoder().decode(bytes) };
      }));
      const module = await (this.options.importModule ?? importVerifiedModule)({ url: scriptUrl, bytes: scriptBytes, exportName: entry.export ?? "default", signal: controller.signal });
      assertRemotePageModule(module, scriptUrl);
      const installStyles = this.options.projectStyles ?? projectStyles;
      let removeStyles: (() => void) | undefined;
      return {
        async mount(context) {
          removeStyles = installStyles(styles, context.target);
          try { await module.mount(context); } catch (error) { removeStyles(); removeStyles = undefined; throw error; }
        },
        async activate() { await module.activate?.(); },
        async deactivate() { await module.deactivate?.(); },
        async snapshot() { return module.snapshot?.(); },
        async restore(state) { await module.restore?.(state); },
        async unmount() { try { await module.unmount(); } finally { removeStyles?.(); removeStyles = undefined; } }
      } as RemotePageModule;
    } finally {
      externalSignal?.removeEventListener("abort", abort);
    }
  }

  private allowed(input: string, label: string): string {
    const url = new URL(input);
    if (url.protocol !== "https:") throw new Error(`${label} must use HTTPS: ${url.href}`);
    if (!this.options.allowedOrigins.includes(url.origin)) throw new Error(`${label} origin is not allowed: ${url.origin}`);
    return url.href;
  }

  private async fetchVerified(url: string, integrity: string, signal: AbortSignal, maximumBytes: number): Promise<Uint8Array> {
    const response = await (this.options.fetcher ?? fetch).call(globalThis, url, { signal, credentials: "omit", redirect: "error" });
    if (!response.ok) throw new Error(`Remote page resource request failed for ${url}: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maximumBytes) throw new Error(`Remote page resource exceeds byte budget for ${url}`);
    if (!await matchesIntegrity(bytes, integrity)) throw new Error(`Remote page resource integrity verification failed for ${url}`);
    return bytes;
  }
}

async function matchesIntegrity(bytes: Uint8Array, integrity: string): Promise<boolean> {
  const match = /^(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(integrity);
  if (!match) return false;
  const algorithm = match[1]!.toUpperCase().replace("SHA", "SHA-");
  const owned = Uint8Array.from(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest(algorithm as AlgorithmIdentifier, owned.buffer));
  let binary = ""; for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary) === match[2];
}

async function importVerifiedModule({ bytes, exportName, signal }: VerifiedPageImportRequest): Promise<RemotePageModule> {
  if (signal.aborted) throw signal.reason;
  const owned = Uint8Array.from(bytes);
  const url = URL.createObjectURL(new Blob([owned.buffer], { type: "text/javascript" }));
  try {
    const namespace = await import(/* @vite-ignore */ url) as Record<string, unknown>;
    return namespace[exportName] as RemotePageModule;
  } finally { URL.revokeObjectURL(url); }
}

function projectStyles(styles: readonly { url: string; css: string }[], target: HTMLElement): () => void {
  const elements = styles.map(({ url, css }) => { const style = document.createElement("style"); style.dataset.camilleSource = url; style.textContent = css; target.prepend(style); return style; });
  return () => { for (const style of elements) style.remove(); };
}

function assertRemotePageModule(module: unknown, url: string): asserts module is RemotePageModule {
  if (typeof module !== "object" || module === null || typeof (module as RemotePageModule).mount !== "function" || typeof (module as RemotePageModule).unmount !== "function") throw new Error(`Remote page ${url} does not export a valid lifecycle module`);
}
