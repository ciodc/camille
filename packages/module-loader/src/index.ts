import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import type { IntegratedMicroAppManifest, IntegrityMetadata } from "@camille/schema-core";
import { parseHtmlEntry, type HtmlEntryDocument, type HtmlStyleAsset } from "./html-entry.js";
import { loadFederatedMicroApp, type FederationRuntimeOptions } from "./module-federation.js";
import { importBrowserVerifiedModule, installBrowserModuleIntegrity, verifyModuleGraph, type ModuleIntegrityMap } from "./verified-module-graph.js";

export interface ModuleLoaderOptions extends FederationRuntimeOptions {
  runtimeVersion: string;
  verifyIntegrity(url: string, integrity: NonNullable<IntegratedMicroAppManifest["integrity"]>, signal: AbortSignal): Promise<boolean>;
  /**
   * Retrieves an ESM entry as bytes that have already been checked against the manifest digest.
   * The verified graph is then registered with the enforced browser loader before execution.
   * Defaults to {@link fetchVerifiedSource}.
   */
  sourceLoader?: ModuleSourceLoader;
  /** Origins the host itself permits, intersected with the manifest's own declaration. */
  allowedOrigins?: readonly string[];
  transportPolicy?: RemoteTransportPolicy;
  fetcher?: typeof fetch;
  retries?: number;
  timeoutMs?: number;
  maxHtmlBytes?: number;
  /**
   * Maximum distinct modules held in the load cache. A shell that outlives several canary flips and
   * rollbacks accumulates one entry per version per app, and each entry pins a module namespace, so
   * an unbounded cache is a slow leak in exactly the long-lived session the platform targets.
   */
  maxCachedModules?: number;
  /** Imports integrity-covered ESM. Defaults to Camille's enforced shim-mode browser importer. */
  verifiedImporter?: (url: string, signal: AbortSignal) => Promise<unknown>;
  /** Installs integrity metadata before importing a verified ESM graph. */
  installModuleIntegrity?: (integrity: ModuleIntegrityMap) => void | Promise<void>;
  supportedCapabilities?: Readonly<Record<string, readonly string[]>>;
  telemetry?(name: string, attributes: Record<string, unknown>): void;
}
export interface RemoteTransportPolicy {
  allowInsecureLoopback?: boolean;
  integrity?: "required" | "optional";
}
export interface ModuleDescriptor { id: string; version: string; entry: string }
export interface ModuleLoader { load(manifest: ModuleDescriptor, signal?: AbortSignal): Promise<MicroAppModule> }
export class LocalModuleLoader implements ModuleLoader { constructor(private readonly modules: Readonly<Record<string, () => Promise<MicroAppModule>>>) {} async load(manifest: ModuleDescriptor): Promise<MicroAppModule> { const load = this.modules[manifest.entry]; if (!load) throw new Error(`No local module adapter registered for "${manifest.entry}"`); return load(); } }

function invokeFetch(fetcher: typeof fetch, input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return fetcher.call(globalThis, input, init);
}

export interface RemoteManifestLoaderOptions { allowedOrigins: string[]; fetcher: typeof fetch; validate(input: unknown): { ok: true; value: IntegratedMicroAppManifest } | { ok: false; errors: unknown[] }; timeoutMs?: number; transportPolicy?: RemoteTransportPolicy; /** Cap on the manifest response body. Defaults to 256 KB. */ maxBytes?: number }
export class RemoteManifestLoader { constructor(private readonly options: RemoteManifestLoaderOptions) {} async load(input: string, externalSignal?: AbortSignal): Promise<IntegratedMicroAppManifest> { const url = assertTransport(input, this.options.transportPolicy); if (!this.options.allowedOrigins.includes(url.origin)) throw new Error(`Manifest origin is not allowed: ${url.origin}`); const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(new Error("Manifest load timeout")), this.options.timeoutMs ?? 5000); const abort = () => controller.abort(externalSignal?.reason); externalSignal?.addEventListener("abort", abort, { once: true }); try { const response = await invokeFetch(this.options.fetcher, url, { signal: controller.signal, credentials: "omit", redirect: "error", headers: { accept: "application/json" } }); if (!response.ok) throw new Error(`Manifest request failed: ${response.status}`); const contentType = response.headers.get("content-type") ?? ""; if (contentType && !contentType.toLowerCase().includes("application/json")) throw new Error(`Manifest returned unsupported content type: ${contentType}`); const body = await response.text(); const limit = this.options.maxBytes ?? 256 * 1024; if (new TextEncoder().encode(body).byteLength > limit) throw new Error(`Manifest exceeds the ${limit} byte limit`); const result = this.options.validate(JSON.parse(body) as unknown); if (!result.ok) throw new Error("Remote integrated manifest failed validation"); return result.value; } finally { clearTimeout(timeout); externalSignal?.removeEventListener("abort", abort); } } }
export interface VerifiedModuleSource { url: string; bytes: ArrayBuffer }
export type ModuleSourceLoader = (url: string, integrity: NonNullable<IntegratedMicroAppManifest["integrity"]>, signal: AbortSignal) => Promise<VerifiedModuleSource>;
/** Compares raw bytes against manifest integrity metadata. */
export async function digestMatches(bytes: ArrayBuffer, integrity: NonNullable<IntegratedMicroAppManifest["integrity"]>): Promise<boolean> { const digest = new Uint8Array(await crypto.subtle.digest(integrity.algorithm.toUpperCase().replace("SHA", "SHA-") as AlgorithmIdentifier, bytes)); let binary = ""; for (const value of digest) binary += String.fromCharCode(value); return btoa(binary) === integrity.digest; }
/** Fetches an entry once and returns the bytes only if they match the declared digest. */
export async function fetchVerifiedSource(url: string, integrity: NonNullable<IntegratedMicroAppManifest["integrity"]>, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<VerifiedModuleSource> { const response = await invokeFetch(fetcher, url, { signal, credentials: "omit", redirect: "error" }); if (!response.ok) throw new Error(`Unable to fetch module for integrity verification: ${response.status}`); const bytes = await response.arrayBuffer(); if (!await digestMatches(bytes, integrity)) throw new Error(`Remote module integrity verification failed for ${url}`); return { url, bytes }; }
/** Retained for the HTML and Module Federation paths, where native SRI gates execution. */
export async function verifyFetchedIntegrity(url: string, integrity: NonNullable<IntegratedMicroAppManifest["integrity"]>, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<boolean> { const response = await invokeFetch(fetcher, url, { signal, credentials: "omit", redirect: "error" }); if (!response.ok) throw new Error(`Unable to fetch module for integrity verification: ${response.status}`); return digestMatches(await response.arrayBuffer(), integrity); }

function tuple(version: string): [number, number, number] { const parts = version.split(".").map(Number); return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]; }
function compare(a: string, b: string): number { const left = tuple(a); const right = tuple(b); for (let index = 0; index < 3; index++) { const delta = left[index]! - right[index]!; if (delta) return delta; } return 0; }
export function satisfiesRuntime(version: string, range: string): boolean {
  return range.split(/\s+/).every((constraint) => { const match = /^(>=|<=|>|<|=)?(\d+\.\d+\.\d+)$/.exec(constraint); if (!match) return false; const result = compare(version, match[2]!); return match[1] === ">=" ? result >= 0 : match[1] === "<=" ? result <= 0 : match[1] === ">" ? result > 0 : match[1] === "<" ? result < 0 : result === 0; });
}
function isModule(value: unknown): value is MicroAppModule { return typeof value === "object" && value !== null && typeof (value as MicroAppModule).mount === "function" && typeof (value as MicroAppModule).unmount === "function"; }
function stableManifestValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableManifestValue);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value as Record<string, unknown>);
  entries.sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(entries.map(([key, nested]) => [key, stableManifestValue(nested)]));
}
function manifestCacheKey(manifest: IntegratedMicroAppManifest): string {
  return `${manifest.id}@${manifest.version}:${JSON.stringify(stableManifestValue(manifest))}`;
}
function assertTransport(input: string, policy: RemoteTransportPolicy = {}): URL {
  const parsed = new URL(input);
  if (parsed.protocol === "https:") return parsed;
  const loopback = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname) && Boolean(parsed.port);
  if (loopback && policy.allowInsecureLoopback === true) return parsed;
  throw new Error(`Remote transport is not allowed: ${parsed.origin}`);
}
function assertAllowed(url: string, allowedOrigins: readonly string[], resource: string, policy?: RemoteTransportPolicy): URL { const parsed = assertTransport(url, policy); if (!allowedOrigins.includes(parsed.origin)) throw new Error(`${resource} origin is not allowed: ${parsed.origin}`); return parsed; }
function allowsUnsignedLoopback(input: string, policy?: RemoteTransportPolicy): boolean {
  if (policy?.allowInsecureLoopback !== true || policy.integrity !== "optional") return false;
  const parsed = new URL(input);
  return parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname) && Boolean(parsed.port);
}

function projectStyles(module: MicroAppModule, stylesheets: readonly HtmlStyleAsset[]): MicroAppModule {
  let installed: HTMLLinkElement[] = [];
  const removeStyles = () => { for (const link of installed) link.remove(); installed = []; };
  return {
    ...(module.bootstrap ? { bootstrap: () => module.bootstrap!() } : {}),
    async mount(context: MicroAppMountContext) {
      if (typeof document !== "undefined") {
        installed = stylesheets.map((style) => {
          const link = document.createElement("link");
          link.rel = "stylesheet";
          link.href = style.url;
          if (style.integrity) { link.integrity = style.integrity; link.crossOrigin = style.crossOrigin || "anonymous"; }
          else if (style.crossOrigin) link.crossOrigin = style.crossOrigin;
          if (style.media) link.media = style.media;
          context.shadowRoot.prepend(link);
          return link;
        });
      }
      try { await module.mount(context); } catch (error) { removeStyles(); throw error; }
    },
    ...(module.activate ? { activate: () => module.activate!() } : {}),
    ...(module.deactivate ? { deactivate: () => module.deactivate!() } : {}),
    ...(module.suspend ? { suspend: () => module.suspend!() } : {}),
    ...(module.resume ? { resume: () => module.resume!() } : {}),
    ...(module.snapshot ? { snapshot: () => module.snapshot!() } : {}),
    ...(module.restore ? { restore: (state: unknown) => module.restore!(state) } : {}),
    async unmount() { try { await module.unmount(); } finally { removeStyles(); } }
  };
}

function currentViteDevelopmentStyles(): Set<HTMLStyleElement> {
  if (typeof document === "undefined") return new Set();
  return new Set(document.head.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]"));
}

function projectViteDevelopmentStyles(module: MicroAppModule, previous: ReadonlySet<HTMLStyleElement>): MicroAppModule {
  if (typeof document === "undefined") return module;
  const sources = Array.from(currentViteDevelopmentStyles()).filter((style) => !previous.has(style));
  if (sources.length === 0) return module;
  for (const source of sources) source.remove();
  let projected: HTMLStyleElement[] = [];
  let observers: MutationObserver[] = [];
  const removeStyles = () => {
    for (const observer of observers) observer.disconnect();
    for (const style of projected) style.remove();
    observers = [];
    projected = [];
  };
  return {
    ...(module.bootstrap ? { bootstrap: () => module.bootstrap!() } : {}),
    async mount(context: MicroAppMountContext) {
      removeStyles();
      for (const source of sources) {
        const style = document.createElement("style");
        style.dataset.camilleViteDevId = source.dataset.viteDevId ?? "";
        style.textContent = source.textContent;
        context.shadowRoot.prepend(style);
        projected.push(style);
        const observer = new MutationObserver(() => { style.textContent = source.textContent; });
        observer.observe(source, { characterData: true, childList: true, subtree: true });
        observers.push(observer);
      }
      try { await module.mount(context); } catch (error) { removeStyles(); throw error; }
    },
    ...(module.activate ? { activate: () => module.activate!() } : {}),
    ...(module.deactivate ? { deactivate: () => module.deactivate!() } : {}),
    ...(module.suspend ? { suspend: () => module.suspend!() } : {}),
    ...(module.resume ? { resume: () => module.resume!() } : {}),
    ...(module.snapshot ? { snapshot: () => module.snapshot!() } : {}),
    ...(module.restore ? { restore: (state: unknown) => module.restore!(state) } : {}),
    async unmount() { try { await module.unmount(); } finally { removeStyles(); } }
  };
}

export class RemoteModuleLoader {
  private readonly cache = new Map<string, Promise<MicroAppModule>>();
  constructor(private readonly options: ModuleLoaderOptions) {}
  load(manifest: IntegratedMicroAppManifest, externalSignal?: AbortSignal): Promise<MicroAppModule> {
    const key = manifestCacheKey(manifest);
    const cached = this.cache.get(key);
    // Re-insert so the most recently used entry is last, which is what eviction reads.
    if (cached) { this.cache.delete(key); this.cache.set(key, cached); return cached; }
    this.options.telemetry?.("module.load.start", { appId: manifest.id, version: manifest.version, entry: manifest.entry, entryType: manifest.entryType ?? "module" });
    const loading = this.loadUncached(manifest, externalSignal).then((module) => { this.options.telemetry?.("module.load.success", { appId: manifest.id, version: manifest.version, entryType: manifest.entryType ?? "module" }); return module; }).catch((error) => { this.cache.delete(key); this.options.telemetry?.("module.load.failure", { appId: manifest.id, version: manifest.version, error: error instanceof Error ? error.message : String(error) }); throw error; });
    this.cache.set(key, loading);
    this.evictOverflow();
    return loading;
  }

  /** Drops the least recently used entries once the cache exceeds its bound. */
  private evictOverflow(): void {
    const limit = this.options.maxCachedModules ?? 32;
    while (this.cache.size > limit) {
      const oldest = this.cache.keys().next();
      if (oldest.done) return;
      this.cache.delete(oldest.value);
    }
  }

  /** Drops a specific application's cached modules, for a rollback that must not reuse them. */
  invalidate(appId: string): number {
    let removed = 0;
    for (const key of [...this.cache.keys()]) if (key.startsWith(`${appId}@`)) { this.cache.delete(key); removed += 1; }
    return removed;
  }

  /** Number of modules currently held. */
  get cachedCount(): number { return this.cache.size; }
  private async loadUncached(manifest: IntegratedMicroAppManifest, externalSignal?: AbortSignal): Promise<MicroAppModule> {
    // The manifest declares where its assets live, but a manifest cannot widen its own boundary:
    // when the host supplies an allowlist the effective set is the intersection of the two.
    const declaredOrigins = manifest.allowedOrigins ?? [];
    const hostOrigins = this.options.allowedOrigins;
    const allowedOrigins = hostOrigins ? declaredOrigins.filter((origin) => hostOrigins.includes(origin)) : declaredOrigins;
    assertAllowed(manifest.entry, allowedOrigins, manifest.entryType === "html" ? "HTML entry" : "Remote module", this.options.transportPolicy);
    if (!satisfiesRuntime(this.options.runtimeVersion, manifest.runtimeRange)) throw new Error(`Incompatible runtime ${this.options.runtimeVersion} for ${manifest.runtimeRange}`);
    for (const capability of manifest.capabilities) { const supported = this.options.supportedCapabilities?.[capability.name]; if (supported && !supported.includes(capability.version)) throw new Error(`Unsupported capability version ${capability.name}@${capability.version}`); }
    const integrityRequired = !allowsUnsignedLoopback(manifest.entry, this.options.transportPolicy);
    if (!manifest.integrity && integrityRequired) throw new Error("Remote entry integrity metadata is required");
    const controller = new AbortController(); const timeoutError = new Error("Remote module load timeout"); const timeout = setTimeout(() => controller.abort(timeoutError), this.options.timeoutMs ?? 10_000);
    const abort = () => controller.abort(externalSignal?.reason); externalSignal?.addEventListener("abort", abort, { once: true });
    try {
      const abortable = <T>(operation: Promise<T>) => Promise.race([operation, new Promise<T>((_, reject) => { if (controller.signal.aborted) reject(controller.signal.reason ?? timeoutError); else controller.signal.addEventListener("abort", () => reject(controller.signal.reason ?? timeoutError), { once: true }); })]);
      if (manifest.entryType === "html") return await this.loadHtmlFederation(manifest, allowedOrigins, controller.signal, abortable);
      const integrity = manifest.integrity;
      const loadSource = this.options.sourceLoader ?? ((url, meta, signal) => fetchVerifiedSource(url, meta, signal, this.options.fetcher ?? fetch));
      const viteStylesBefore = integrity || integrityRequired ? new Set<HTMLStyleElement>() : currentViteDevelopmentStyles();
      let last: unknown;
      for (let attempt = 0; attempt <= (this.options.retries ?? 0); attempt++) {
        try {
          const namespace = integrity
            ? await (async () => {
                const graph = await abortable(verifyModuleGraph({
                  entry: manifest.entry,
                  entryIntegrity: integrity,
                  moduleIntegrity: manifest.moduleIntegrity,
                  signal: controller.signal,
                  loadSource,
                  assertAllowed: (url) => { assertAllowed(url, allowedOrigins, "Module graph dependency", this.options.transportPolicy); }
                }));
                if (this.options.installModuleIntegrity) await abortable(Promise.resolve(this.options.installModuleIntegrity(graph)));
                else await abortable(installBrowserModuleIntegrity(graph, this.options.retries ?? 0));
                return await abortable((this.options.verifiedImporter ?? importBrowserVerifiedModule)(manifest.entry, controller.signal)) as { default?: unknown };
              })()
            : await abortable(this.options.importer(manifest.entry, controller.signal)) as { default?: unknown };
          if (!isModule(namespace.default)) throw new Error(`Entry for ${manifest.id} does not export a default MicroAppModule`);
          return integrity || integrityRequired ? namespace.default : projectViteDevelopmentStyles(namespace.default, viteStylesBefore);
        } catch (error) { last = error; if (controller.signal.aborted || attempt === (this.options.retries ?? 0)) throw error; }
      }
      throw last;
    } finally { clearTimeout(timeout); externalSignal?.removeEventListener("abort", abort); }
  }
  private async loadHtmlFederation(manifest: IntegratedMicroAppManifest, allowedOrigins: readonly string[], signal: AbortSignal, abortable: <T>(operation: Promise<T>) => Promise<T>): Promise<MicroAppModule> {
    const federation = manifest.federation;
    if (!federation) throw new Error(`HTML entry ${manifest.id} requires a federation descriptor`);
    const entryIntegrityRequired = !allowsUnsignedLoopback(manifest.entry, this.options.transportPolicy);
    if (!manifest.integrity && entryIntegrityRequired) throw new Error(`HTML entry integrity metadata is required for ${manifest.id}`);
    if (manifest.integrity && !await abortable(this.options.verifyIntegrity(manifest.entry, manifest.integrity, signal))) throw new Error(`HTML entry integrity verification failed for ${manifest.id}`);
    const document = await this.fetchHtmlDocument(manifest.entry, signal, abortable);
    assertAllowed(document.baseUrl, allowedOrigins, "HTML base URL", this.options.transportPolicy);
    for (const style of document.stylesheets) assertAllowed(style.url, allowedOrigins, "Stylesheet", this.options.transportPolicy);
    for (const preload of document.modulePreloads) assertAllowed(preload, allowedOrigins, "Module preload", this.options.transportPolicy);
    const hinted = document.federationRemote;
    if (hinted?.remoteName && hinted.remoteName !== federation.remoteName) throw new Error(`HTML federation remote name ${hinted.remoteName} does not match manifest ${federation.remoteName}`);
    const configuredRemote = federation.remoteEntry ? new URL(federation.remoteEntry, document.baseUrl).href : undefined;
    if (configuredRemote && hinted && configuredRemote !== hinted.url) throw new Error("HTML federation remote entry does not match the manifest");
    const remoteEntry = configuredRemote ?? hinted?.url;
    if (!remoteEntry) throw new Error(`HTML entry for ${manifest.id} does not declare a Module Federation remote`);
    assertAllowed(remoteEntry, allowedOrigins, "Federation remote", this.options.transportPolicy);
    const remoteIntegrity: IntegrityMetadata | undefined = federation.integrity ?? hinted?.integrity;
    const remoteIntegrityRequired = !allowsUnsignedLoopback(remoteEntry, this.options.transportPolicy);
    if (!remoteIntegrity && remoteIntegrityRequired) throw new Error(`Federation remote integrity metadata is required for ${manifest.id}`);
    const remoteType = federation.remoteType ?? hinted?.remoteType ?? "script";
    const unsignedDevelopmentRemote = !remoteIntegrity && !remoteIntegrityRequired;
    const viteStylesBefore = unsignedDevelopmentRemote ? currentViteDevelopmentStyles() : new Set<HTMLStyleElement>();
    let last: unknown;
    for (let attempt = 0; attempt <= (this.options.retries ?? 0); attempt++) {
      try {
        let federationOptions: FederationRuntimeOptions = this.options;
        if (remoteIntegrity && remoteType === "module") {
          const loadSource = this.options.sourceLoader ?? ((url: string, meta: IntegrityMetadata, sourceSignal: AbortSignal) => fetchVerifiedSource(url, meta, sourceSignal, this.options.fetcher ?? fetch));
          const graph = await abortable(verifyModuleGraph({
            entry: remoteEntry,
            entryIntegrity: remoteIntegrity,
            moduleIntegrity: federation.moduleIntegrity,
            signal,
            loadSource,
            assertAllowed: (url) => { assertAllowed(url, allowedOrigins, "Federation module graph dependency", this.options.transportPolicy); }
          }));
          if (this.options.installModuleIntegrity) await abortable(Promise.resolve(this.options.installModuleIntegrity(graph)));
          else await abortable(installBrowserModuleIntegrity(graph, this.options.retries ?? 0));
          federationOptions = { ...this.options, importer: this.options.verifiedImporter ?? importBrowserVerifiedModule };
        } else if (remoteIntegrity && !await abortable(this.options.verifyIntegrity(remoteEntry, remoteIntegrity, signal))) {
          throw new Error(`Federation remote integrity verification failed for ${manifest.id}`);
        }
        const module = await abortable(loadFederatedMicroApp({ remoteName: federation.remoteName, remoteEntry, remoteType, exposedModule: federation.exposedModule, shareScope: federation.shareScope ?? "default", integrity: remoteIntegrity }, federationOptions, signal));
        return projectStyles(unsignedDevelopmentRemote ? projectViteDevelopmentStyles(module, viteStylesBefore) : module, document.stylesheets);
      } catch (error) { last = error; if (signal.aborted || attempt === (this.options.retries ?? 0)) throw error; }
    }
    throw last;
  }
  private async fetchHtmlDocument(entry: string, signal: AbortSignal, abortable: <T>(operation: Promise<T>) => Promise<T>): Promise<HtmlEntryDocument> {
    const response = await abortable(invokeFetch(this.options.fetcher ?? fetch, entry, { signal, credentials: "omit", redirect: "error", headers: { accept: "text/html" } }));
    if (!response.ok) throw new Error(`HTML entry request failed: ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("text/html")) throw new Error(`HTML entry returned unsupported content type: ${contentType || "missing"}`);
    const html = await abortable(response.text());
    if (new TextEncoder().encode(html).byteLength > (this.options.maxHtmlBytes ?? 512 * 1024)) throw new Error("HTML entry exceeds the configured size limit");
    return parseHtmlEntry(html, entry);
  }
}

export { parseHtmlEntry, loadFederatedMicroApp };
export type { HtmlEntryDocument, HtmlStyleAsset, FederationRuntimeOptions };
export { importBrowserVerifiedModule, installBrowserModuleIntegrity, verifyModuleGraph } from "./verified-module-graph.js";
export type { ModuleIntegrityMap, VerifyModuleGraphOptions } from "./verified-module-graph.js";
export { IntegratedModuleLoader } from "./integrated-loader.js";
export type { IntegratedModuleLoaderOptions, LocalIntegratedLoader, RemoteIntegratedLoader } from "./integrated-loader.js";
export * from "./platform-runtime.js";
export * from "./control-plane.js";
