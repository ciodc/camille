import type { EmbeddedRouteState } from "@camille/bridge-core";
import type { IntegratedMicroAppManifest, RoutingPolicy } from "@camille/schema-core";
import { RolloutResolver, resolveSsrDescriptor } from "./platform-runtime.js";

export interface RouteEndpoint { current(): EmbeddedRouteState; replace(route: EmbeddedRouteState): void | Promise<void>; subscribe(listener: (route: EmbeddedRouteState) => void): () => void }
function normalizePath(path: string): string { const normalized = `/${path}`.replace(/\/{2,}/g, "/"); return normalized.length > 1 && normalized.endsWith("/") ? normalized.slice(0, -1) : normalized; }
export class EmbeddedRouteSynchronizer {
  private updating = false;
  connect(policy: RoutingPolicy | undefined, host: RouteEndpoint, child: RouteEndpoint): () => void {
    const resolved = policy ?? { mode: "host" as const, sync: "none" as const };
    if (resolved.sync === "none" || resolved.mode === "host") return () => undefined;
    const base = normalizePath(resolved.basePath ?? "/");
    const toChild = async (route: EmbeddedRouteState) => { if (this.updating) return; this.updating = true; try { const childPath = route.path === base ? "/" : route.path.startsWith(`${base}/`) ? route.path.slice(base.length) : route.path; await child.replace({ ...route, path: normalizePath(childPath) }); } finally { this.updating = false; } };
    const toHost = async (route: EmbeddedRouteState) => { if (this.updating) return; this.updating = true; try { const path = route.path === "/" ? base : normalizePath(`${base}/${route.path}`); await host.replace({ ...route, path }); } finally { this.updating = false; } };
    void toChild(host.current()); const stopHost = host.subscribe((route) => { void toChild(route); }); const stopChild = child.subscribe((route) => { void toHost(route); }); return () => { stopHost(); stopChild(); };
  }
}

/**
 * One version of one application, covering both planes.
 *
 * The module manifest and the declarative schema move together under one signature, so a schema
 * publish is versioned, canaried and rolled back by exactly the mechanism that governs code.
 * Schemas ship as data and reach users faster than code; putting them on a separate path is what
 * makes them the fast way around change management.
 */
export interface CatalogChannel {
  version: string;
  manifestUrl: string;
  integrity?: string;
  /** Declarative schema for this version, when the application ships one. */
  schemaUrl?: string;
  /** Digest of the schema document, in `<algorithm>-<base64>` form. */
  schemaIntegrity?: string;
}
export interface MicroAppCatalogRecord { appId: string; channels: Record<string, CatalogChannel>; rollout?: { canaryChannel?: string; canaryPercent?: number; fallbackChannel?: string; tenantChannels?: Record<string, string>; killSwitch?: boolean }; signature?: string; issuedAt?: string }
export interface CatalogVerifier { verify(record: MicroAppCatalogRecord): boolean | Promise<boolean> }
/** Raised when a catalog record fails signature verification. Never recoverable through last-known-good. */
export class CatalogVerificationError extends Error { constructor(appId: string, reason: string) { super(`Catalog signature verification failed for ${appId}: ${reason}`); this.name = "CatalogVerificationError"; } }

/** Canonical bytes a catalog signature covers: the record without its own signature field. */
export function catalogSigningPayload(record: MicroAppCatalogRecord): Uint8Array<ArrayBuffer> {
  const { signature: _signature, ...signed } = record;
  const usered = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(usered);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().map((key) => [key, usered((value as Record<string, unknown>)[key])]));
    return value;
  };
  return new TextEncoder().encode(JSON.stringify(usered(signed)));
}

export interface WebCryptoCatalogVerifierOptions {
  /** Public keys trusted to sign catalog records, imported by the host. */
  keys: readonly CryptoKey[];
  algorithm?: EcdsaParams | AlgorithmIdentifier;
  /** Reject records whose issuedAt is older than this, defeating rollback of a previously valid catalog. */
  maxAgeMs?: number;
  now?: () => number;
}
/**
 * Verifies detached base64 signatures over the canonical record bytes.
 * The host owns key import, so key distribution and rotation stay outside the bundle.
 */
export class WebCryptoCatalogVerifier implements CatalogVerifier {
  constructor(private readonly options: WebCryptoCatalogVerifierOptions) { if (options.keys.length === 0) throw new Error("A catalog verifier requires at least one trusted key"); }
  async verify(record: MicroAppCatalogRecord): Promise<boolean> {
    if (typeof record.signature !== "string" || record.signature.length === 0) return false;
    if (this.options.maxAgeMs !== undefined) {
      const issuedAt = record.issuedAt ? Date.parse(record.issuedAt) : Number.NaN;
      if (!Number.isFinite(issuedAt)) return false;
      if ((this.options.now?.() ?? Date.now()) - issuedAt > this.options.maxAgeMs) return false;
    }
    let signature: Uint8Array<ArrayBuffer>;
    try {
      const raw = atob(record.signature);
      signature = new Uint8Array(raw.length);
      for (let index = 0; index < raw.length; index++) signature[index] = raw.charCodeAt(index);
    } catch { return false; }
    const algorithm = this.options.algorithm ?? { name: "ECDSA", hash: "SHA-256" };
    const payload = catalogSigningPayload(record);
    for (const key of this.options.keys) {
      if (await crypto.subtle.verify(algorithm, key, signature, payload)) return true;
    }
    return false;
  }
}
export interface LastKnownGoodStore { get(appId: string): Promise<CatalogChannel | undefined>; set(appId: string, channel: CatalogChannel): Promise<void> }
export class MemoryLastKnownGoodStore implements LastKnownGoodStore { private readonly values = new Map<string, CatalogChannel>(); async get(appId: string): Promise<CatalogChannel | undefined> { return this.values.get(appId); } async set(appId: string, channel: CatalogChannel): Promise<void> { this.values.set(appId, channel); } }

/** Minimal synchronous key/value surface, satisfied by localStorage and by host-owned equivalents. */
export interface PersistentKeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
/**
 * Last-known-good that survives a reload. An in-memory store is cleared by the page refresh that a
 * bad rollout provokes, which is exactly when the fallback is needed.
 */
export class PersistentLastKnownGoodStore implements LastKnownGoodStore {
  constructor(private readonly storage: PersistentKeyValueStore, private readonly prefix = "camille:lkg:") {}
  private key(appId: string): string { return `${this.prefix}${appId}`; }
  async get(appId: string): Promise<CatalogChannel | undefined> {
    const raw = this.storage.getItem(this.key(appId));
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw) as CatalogChannel;
      if (!parsed || typeof parsed.version !== "string" || typeof parsed.manifestUrl !== "string") throw new Error("malformed");
      return parsed;
    } catch { this.storage.removeItem(this.key(appId)); return undefined; }
  }
  async set(appId: string, channel: CatalogChannel): Promise<void> {
    try { this.storage.setItem(this.key(appId), JSON.stringify(channel)); } catch { /* quota or private mode: last-known-good degrades to in-memory */ }
  }
}
export interface CatalogResolutionContext { subjectId: string; tenantId?: string; preferredChannel?: string }
export interface CatalogResolverOptions {
  allowedOrigins: readonly string[];
  fetcher?: typeof fetch;
  /** Required unless {@link allowUnsignedCatalogs} is explicitly set for local development. */
  verifier?: CatalogVerifier;
  /** Development-only escape hatch. Production hosts must supply a verifier instead. */
  allowUnsignedCatalogs?: boolean;
  lastKnownGood?: LastKnownGoodStore;
  timeoutMs?: number;
}
export class DynamicCatalogResolver {
  private readonly rollout = new RolloutResolver();
  constructor(private readonly options: CatalogResolverOptions) {
    if (!options.verifier && options.allowUnsignedCatalogs !== true) throw new Error("DynamicCatalogResolver requires a CatalogVerifier, or an explicit allowUnsignedCatalogs opt-out");
  }
  async resolve(url: string, context: CatalogResolutionContext, signal?: AbortSignal): Promise<CatalogChannel> {
    const parsed = new URL(url); if (!this.options.allowedOrigins.includes(parsed.origin)) throw new Error(`Catalog origin is not allowed: ${parsed.origin}`);
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(new Error("Catalog load timeout")), this.options.timeoutMs ?? 5000); const abort = () => controller.abort(signal?.reason); signal?.addEventListener("abort", abort, { once: true });
    try {
      const response = await (this.options.fetcher ?? fetch)(parsed, { signal: controller.signal, credentials: "omit", redirect: "error", headers: { accept: "application/json" } }); if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`);
      const record = await response.json() as MicroAppCatalogRecord; if (!record || typeof record.appId !== "string" || record.appId.length === 0 || !record.channels || Object.keys(record.channels).length === 0) throw new Error("Invalid catalog record");
      // Signature failure means the record is untrusted, not unavailable: it must never reach
      // last-known-good, because that would let a forged catalog force a silent downgrade.
      if (this.options.verifier && !await this.options.verifier.verify(record)) throw new CatalogVerificationError(record.appId, "no trusted key produced this signature");
      const requested = context.tenantId && record.rollout?.tenantChannels?.[context.tenantId] ? record.rollout.tenantChannels[context.tenantId]! : context.preferredChannel ?? "stable"; const stable = record.channels[requested] ?? record.channels.stable; if (!stable) throw new Error(`Catalog ${record.appId} has no stable or ${requested} channel`);
      let selected = stable; const canaryName = record.rollout?.canaryChannel;
      if (canaryName && record.channels[canaryName]) { const fallbackVersion = record.rollout?.fallbackChannel ? record.channels[record.rollout.fallbackChannel]?.version as `${number}.${number}.${number}` | undefined : undefined; const decision = this.rollout.resolve({ canaryPercent: record.rollout?.canaryPercent ?? 0, killSwitch: record.rollout?.killSwitch, fallbackVersion }, { appId: record.appId, subjectId: context.subjectId, tenantId: context.tenantId, stableVersion: stable.version, canaryVersion: record.channels[canaryName]!.version }); selected = Object.values(record.channels).find((channel) => channel.version === decision.version) ?? stable; }
      const manifestOrigin = new URL(selected.manifestUrl).origin; if (!this.options.allowedOrigins.includes(manifestOrigin)) throw new Error(`Resolved manifest origin is not allowed: ${manifestOrigin}`); await this.options.lastKnownGood?.set(record.appId, selected); return selected;
    } catch (error) {
      if (error instanceof CatalogVerificationError) throw error;
      const appId = parsed.pathname.split("/").filter(Boolean).at(-1)?.replace(/\.json$/, "");
      const fallback = appId ? await this.options.lastKnownGood?.get(appId) : undefined;
      if (fallback) return fallback;
      throw error;
    }
    finally { clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  }
}

/**
 * Local, last-resort fallback after repeated failures in *this* browser.
 *
 * This is not the fleet's rollback decision and must not be mistaken for one. Each client
 * discovers a bad version independently, after its own users have already hit it N times. The
 * authoritative signal is the catalog's `killSwitch`, set centrally from aggregated health — see
 * {@link TransportHealthReporter} for the reporting half of that loop.
 */
export class HealthRollbackController {
  private readonly failures = new Map<string, number>();
  constructor(private readonly threshold = 3, private readonly reporter?: HealthReporter) {}
  report(appId: string, healthy: boolean, fallback?: CatalogChannel, context: { version?: string; reason?: string } = {}): CatalogChannel | undefined {
    this.reporter?.report({ appId, healthy, version: context.version, reason: context.reason, at: new Date().toISOString() });
    if (healthy) { this.failures.delete(appId); return undefined; }
    const failures = (this.failures.get(appId) ?? 0) + 1;
    this.failures.set(appId, failures);
    return failures >= this.threshold ? fallback : undefined;
  }
}

export interface HealthReport { appId: string; healthy: boolean; version?: string; instanceId?: string; reason?: string; at: string }
export interface HealthReporter { report(report: HealthReport): void }

export interface TransportHealthReporterOptions {
  /** Bounded retries for a failed batch before it is abandoned. Defaults to 5. */
  maxRetries?: number;
  /** Collector that aggregates fleet health and drives the catalog kill switch. */
  endpoint: string;
  fetcher?: typeof fetch;
  batchSize?: number;
  flushIntervalMs?: number;
  maxQueue?: number;
}

/**
 * Sends local health to a central collector so the rollback decision can be made once, from
 * aggregate evidence, instead of independently in every browser that happens to fail.
 *
 * Unhealthy reports flush immediately: the whole value of the signal is arriving before the next
 * user hits the same version.
 */
export class TransportHealthReporter implements HealthReporter {
  private queue: HealthReport[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  constructor(private readonly options: TransportHealthReporterOptions) {}
  report(report: HealthReport): void {
    if (this.queue.length >= (this.options.maxQueue ?? 500)) this.queue.shift();
    this.queue.push(report);
    if (!report.healthy || this.queue.length >= (this.options.batchSize ?? 20)) { void this.flush(); return; }
    this.timer ??= setTimeout(() => { void this.flush(); }, this.options.flushIntervalMs ?? 10_000);
  }
  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (this.queue.length === 0) return;
    const batch = this.queue;
    this.queue = [];
    try {
      const response = await (this.options.fetcher ?? fetch).call(globalThis, this.options.endpoint, {
        method: "POST", credentials: "omit", redirect: "error", keepalive: true,
        headers: { "content-type": "application/json" }, body: JSON.stringify({ reports: batch })
      });
      if (!response.ok) throw new Error(`Health transport failed: ${response.status}`);
      this.attempt = 0;
    } catch {
      this.requeue(batch);
    }
  }

  /**
   * Returns a failed batch to the front of the queue and schedules a bounded, backing-off retry.
   *
   * Dequeuing before sending drops the batch on any failure, so a collector outage silently erases
   * exactly the reports an incident needs. Retries are bounded so a permanently unreachable
   * collector cannot pin the queue forever.
   */
  private requeue(batch: typeof this.queue): void {
    this.queue = [...batch, ...this.queue].slice(-(this.options.maxQueue ?? 1000));
    if (this.attempt >= (this.options.maxRetries ?? 5)) { this.attempt = 0; return; }
    const backoff = Math.min(30_000, (this.options.flushIntervalMs ?? 5000) * 2 ** this.attempt);
    this.attempt += 1;
    this.timer ??= setTimeout(() => { void this.flush(); }, backoff);
  }
}

export interface SsrRenderContext { url: string; locale?: string; tenantId?: string; userClaims?: Record<string, unknown> }
export interface SsrFragment { html: string; hydration: "full" | "islands" | "none"; headers: Record<string, string> }
export interface SsrCoordinatorOptions { fetcher?: typeof fetch; maxBytes?: number }
export class SsrFragmentCoordinator {
  constructor(private readonly options: SsrCoordinatorOptions = {}) {}
  async render(manifest: IntegratedMicroAppManifest, context: SsrRenderContext, signal?: AbortSignal): Promise<SsrFragment | undefined> {
    const descriptor = resolveSsrDescriptor(manifest); if (!descriptor) return undefined;
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(new Error(`SSR timeout for ${manifest.id}`)), descriptor.timeoutMs); const abort = () => controller.abort(signal?.reason); signal?.addEventListener("abort", abort, { once: true });
    try { const response = await (this.options.fetcher ?? fetch)(descriptor.entry, { method: "POST", signal: controller.signal, credentials: "omit", redirect: "error", headers: { "content-type": "application/json", accept: "text/html" }, body: JSON.stringify(context) }); if (!response.ok) throw new Error(`SSR request failed for ${manifest.id}: ${response.status}`); const contentType = response.headers.get("content-type") ?? ""; if (!contentType.includes("text/html")) throw new Error(`SSR response for ${manifest.id} is not HTML`); const html = await response.text(); if (new TextEncoder().encode(html).byteLength > (this.options.maxBytes ?? 512 * 1024)) throw new Error(`SSR fragment for ${manifest.id} exceeds the size limit`); return { html, hydration: descriptor.hydration, headers: Object.fromEntries(response.headers.entries()) }; }
    finally { clearTimeout(timeout); signal?.removeEventListener("abort", abort); }
  }
}
