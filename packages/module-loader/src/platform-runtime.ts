import type { HostBridge, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import type { CompatibilityPolicyDescriptor, CompositionPolicy, IntegratedMicroAppManifest, OfflineCachePolicy, PrefetchPolicy, RolloutPolicy, RuntimeBudgetPolicy, SharedDependencyPolicy, SsrPolicy } from "@camille/schema-core";

export interface RuntimeResource { url: string; kind: "html" | "script" | "style" | "manifest"; bytes?: number }
export interface NetworkProfile { saveData?: boolean; effectiveType?: "slow-2g" | "2g" | "3g" | "4g" }
export interface PrefetchEnvironment { fetcher: typeof fetch; network(): NetworkProfile; idle(callback: () => void): void; observe?(element: Element, callback: () => void): () => void }
const networkRank: Record<string, number> = { "slow-2g": 0, "2g": 1, "3g": 2, "4g": 3 };
export class PrefetchScheduler {
  private active = 0; private readonly completed = new Set<string>();
  constructor(private readonly environment: PrefetchEnvironment) {}
  schedule(policy: PrefetchPolicy | undefined, resources: readonly RuntimeResource[], trigger?: Element): () => void {
    const resolved = policy ?? { strategy: "none" as const };
    if (resolved.strategy === "none" || !this.networkAllowed(resolved)) return () => undefined;
    const run = () => { void this.prefetch(resolved, resources); };
    if (resolved.strategy === "eager" || resolved.strategy === "route-predictive") run();
    else if (resolved.strategy === "idle") this.environment.idle(run);
    else if (resolved.strategy === "visible" && trigger && this.environment.observe) return this.environment.observe(trigger, run);
    else if (resolved.strategy === "hover" && trigger) { trigger.addEventListener("pointerenter", run, { once: true }); return () => trigger.removeEventListener("pointerenter", run); }
    return () => undefined;
  }
  private networkAllowed(policy: PrefetchPolicy): boolean { const profile = this.environment.network(); if (policy.network?.disableOnSaveData && profile.saveData) return false; const minimum = policy.network?.minimumEffectiveType; return !minimum || (networkRank[profile.effectiveType ?? "4g"] ?? 3) >= (networkRank[minimum] ?? 3); }
  private async prefetch(policy: PrefetchPolicy, resources: readonly RuntimeResource[]): Promise<void> {
    const maxConcurrent = policy.budget?.maxConcurrent ?? 2; const maxBytes = policy.budget?.maxBytes ?? Number.POSITIVE_INFINITY; let selectedBytes = 0;
    const queue = resources.filter((resource) => { if (this.completed.has(resource.url)) return false; selectedBytes += resource.bytes ?? 0; return selectedBytes <= maxBytes; });
    await Promise.all(queue.map(async (resource) => { while (this.active >= maxConcurrent) await new Promise((resolve) => setTimeout(resolve, 4)); this.active++; try { const response = await this.environment.fetcher(resource.url, { credentials: "omit", redirect: "error", headers: { purpose: "prefetch" } }); if (!response.ok) throw new Error(`Prefetch failed for ${resource.url}: ${response.status}`); await response.arrayBuffer(); this.completed.add(resource.url); } finally { this.active--; } }));
  }
}

export interface SharedResolution { dependency: string; outcome: "shared" | "bundle" | "rejected"; hostVersion?: string; reason?: string }
interface SemverVersion { major: number; minor: number; patch: number; prerelease?: string }
function parseSemver(version: string): SemverVersion | undefined { const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(version.trim()); return match ? { major: Number(match[1]), minor: Number(match[2] ?? 0), patch: Number(match[3] ?? 0), prerelease: match[4] } : undefined; }
function compareSemver(left: SemverVersion, right: SemverVersion): number { const core = left.major - right.major || left.minor - right.minor || left.patch - right.patch; if (core) return Math.sign(core); if (left.prerelease === right.prerelease) return 0; if (!left.prerelease) return 1; if (!right.prerelease) return -1; return left.prerelease.localeCompare(right.prerelease, undefined, { numeric: true }); }
function increment(version: SemverVersion, part: "major" | "minor" | "patch"): SemverVersion { if (part === "major") return { major: version.major + 1, minor: 0, patch: 0 }; if (part === "minor") return { major: version.major, minor: version.minor + 1, patch: 0 }; return { major: version.major, minor: version.minor, patch: version.patch + 1 }; }
function satisfiesComparator(version: SemverVersion, operator: string, expected: SemverVersion): boolean { const comparison = compareSemver(version, expected); if (operator === ">") return comparison > 0; if (operator === ">=") return comparison >= 0; if (operator === "<") return comparison < 0; if (operator === "<=") return comparison <= 0; return comparison === 0; }
function satisfiesRangePart(version: SemverVersion, comparator: string): boolean {
  const match = /^(\^|~|>=|<=|>|<|=)?\s*(v?\d+(?:\.\d+)?(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/.exec(comparator.trim());
  if (!match) return false;
  const operator = match[1] ?? "="; const expected = parseSemver(match[2]!); if (!expected) return false;
  if (operator === "^") { const upper = expected.major > 0 ? increment(expected, "major") : expected.minor > 0 ? increment(expected, "minor") : increment(expected, "patch"); return compareSemver(version, expected) >= 0 && compareSemver(version, upper) < 0; }
  if (operator === "~") { const upper = increment(expected, "minor"); return compareSemver(version, expected) >= 0 && compareSemver(version, upper) < 0; }
  return satisfiesComparator(version, operator, expected);
}
function satisfiesSemverRange(version: string, range: string): boolean { const parsed = parseSemver(version); if (!parsed) return false; return range.split("||").some((alternative) => alternative.trim().split(/\s+/).filter(Boolean).every((part) => satisfiesRangePart(parsed, part))); }
export class SharedDependencyGovernor {
  resolve(required: Readonly<Record<string, SharedDependencyPolicy>> | undefined, host: Readonly<Record<string, string>>): SharedResolution[] { return Object.entries(required ?? {}).map(([dependency, policy]) => { const hostVersion = host[dependency]; if (!hostVersion) return policy.fallback === "reject" ? { dependency, outcome: "rejected", reason: "host dependency missing" } : { dependency, outcome: "bundle", reason: "host dependency missing" }; const incompatible = Boolean(policy.requiredVersion && !satisfiesSemverRange(hostVersion, policy.requiredVersion)); if (incompatible && policy.strictVersion) return policy.fallback === "bundle" ? { dependency, outcome: "bundle", hostVersion, reason: "strict version conflict" } : { dependency, outcome: "rejected", hostVersion, reason: "strict version conflict" }; return { dependency, outcome: "shared", hostVersion }; }); }
  assert(resolutions: readonly SharedResolution[]): void { const rejected = resolutions.filter((resolution) => resolution.outcome === "rejected"); if (rejected.length) throw new Error(`Shared dependency policy rejected: ${rejected.map(({ dependency, reason }) => `${dependency} (${reason})`).join(", ")}`); }
}

export interface RuntimePluginContext { manifest: IntegratedMicroAppManifest; instanceId?: string; attributes: Record<string, unknown> }
export interface RuntimeResourceContext extends RuntimePluginContext { resource: RuntimeResource }
export interface RuntimeFailureContext extends RuntimePluginContext { error: unknown; phase: string }
export interface CamilleRuntimePlugin { name: string; beforeManifestLoad?(context: RuntimePluginContext): void | Promise<void>; afterManifestLoad?(context: RuntimePluginContext): void | Promise<void>; beforeResourceLoad?(context: RuntimeResourceContext): RuntimeResource | void | Promise<RuntimeResource | void>; beforeMount?(context: RuntimePluginContext): void | Promise<void>; afterMount?(context: RuntimePluginContext): void | Promise<void>; beforeUnmount?(context: RuntimePluginContext): void | Promise<void>; onFailure?(context: RuntimeFailureContext): void | Promise<void> }
export class RuntimePluginManager {
  constructor(private readonly plugins: readonly CamilleRuntimePlugin[] = []) { const names = new Set<string>(); for (const plugin of plugins) { if (names.has(plugin.name)) throw new Error(`Duplicate runtime plugin ${plugin.name}`); names.add(plugin.name); } }
  async run(hook: "beforeManifestLoad" | "afterManifestLoad" | "beforeMount" | "afterMount" | "beforeUnmount", context: RuntimePluginContext): Promise<void> { for (const plugin of this.plugins) await plugin[hook]?.(context); }
  async resource(context: RuntimeResourceContext): Promise<RuntimeResource> { let resource = context.resource; for (const plugin of this.plugins) resource = await plugin.beforeResourceLoad?.({ ...context, resource }) ?? resource; if (!resource.url.startsWith("https://")) throw new Error("Runtime plugins may not rewrite resources to non-HTTPS URLs"); return resource; }
  async failure(context: RuntimeFailureContext): Promise<void> { for (const plugin of this.plugins) await plugin.onFailure?.(context); }
}

function stablePercent(input: string): number { let hash = 2166136261; for (const char of input) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619); return (hash >>> 0) % 100; }
export interface RolloutContext { appId: string; tenantId?: string; subjectId: string; stableVersion: string; canaryVersion?: string }
export class RolloutResolver { resolve(policy: RolloutPolicy | undefined, context: RolloutContext): { version: string; reason: string } { if (policy?.killSwitch) { if (!policy.fallbackVersion) throw new Error(`Kill switch active for ${context.appId} without fallbackVersion`); return { version: policy.fallbackVersion, reason: "kill-switch" }; } const tenant = context.tenantId && policy?.tenantOverrides?.[context.tenantId]; if (tenant) return { version: tenant, reason: "tenant-override" }; if (context.canaryVersion && stablePercent(`${context.appId}:${context.subjectId}`) < (policy?.canaryPercent ?? 0)) return { version: context.canaryVersion, reason: "canary" }; return { version: context.stableVersion, reason: "stable" }; } }
export class CompositionGuard { assert(parent: { id: string; composition?: CompositionPolicy }, childId: string, depth: number): void { const policy = parent.composition; if (!policy?.allowChildren) throw new Error(`${parent.id} cannot compose child applications`); if (policy.allowedChildren && !policy.allowedChildren.includes(childId)) throw new Error(`${childId} is not an allowed child of ${parent.id}`); if (depth > (policy.maximumDepth ?? 1)) throw new Error(`Composition depth ${depth} exceeds the limit for ${parent.id}`); } }

export interface ContractShape { manifestVersion: string; capabilities: readonly string[]; events: readonly string[] }
export class CompatibilityPolicy { compare(policy: CompatibilityPolicyDescriptor | undefined, previous: ContractShape, next: ContractShape): string[] { const errors: string[] = []; if ((policy?.manifest ?? "backward") !== "none" && previous.manifestVersion !== next.manifestVersion) errors.push("manifest version changed"); if (["backward", "full"].includes(policy?.capabilities ?? "backward")) for (const capability of previous.capabilities) if (!next.capabilities.includes(capability)) errors.push(`capability removed: ${capability}`); if (["backward", "full"].includes(policy?.events ?? "backward")) for (const event of previous.events) if (!next.events.includes(event)) errors.push(`event removed: ${event}`); if (policy?.deprecatedAfter && Date.now() >= Date.parse(policy.deprecatedAfter)) errors.push(`contract expired on ${policy.deprecatedAfter}`); return errors; } }

export interface RuntimeMeasurements { [key: string]: number | undefined; htmlBytes?: number; remoteEntryBytes?: number; initialJsBytes?: number; initialCssBytes?: number; requestCount?: number; mountMs?: number; activateMs?: number; deactivateMs?: number; unmountMs?: number; longTaskMs?: number; heapGrowthBytes?: number; activeTimers?: number; activeListeners?: number }
export class RuntimeBudgetViolation extends Error { constructor(public readonly metric: string, public readonly actual: number, public readonly limit: number) { super(`Runtime budget exceeded for ${metric}: ${actual} > ${limit}`); } }
export class RuntimeBudgetMonitor { assert(policy: RuntimeBudgetPolicy | undefined, measurements: RuntimeMeasurements): void { for (const [metric, limit] of Object.entries(policy ?? {})) { const actual = measurements[metric]; if (typeof limit === "number" && typeof actual === "number" && actual > limit) throw new RuntimeBudgetViolation(metric, actual, limit); } } }

export type InspectorLifecycleState = "registered" | "prefetched" | "mounted" | "active" | "inactive" | "suspended" | "destroyed" | "failed";
export interface RuntimeInspectorRecord { appId: string; instanceId: string; version: string; entry: string; isolation: string; state: InspectorLifecycleState; route?: string; capabilities: string[]; sharedDependencies?: SharedResolution[]; measurements?: RuntimeMeasurements; failure?: string; updatedAt: number }
export class RuntimeInspector {
  private readonly records = new Map<string, RuntimeInspectorRecord>();
  register(manifest: IntegratedMicroAppManifest, instanceId: string): RuntimeInspectorRecord { const record: RuntimeInspectorRecord = { appId: manifest.id, instanceId, version: manifest.version, entry: manifest.entry, isolation: manifest.isolation?.mode ?? "shadow-dom", state: "registered", capabilities: manifest.capabilities.map(({ name }) => name), updatedAt: Date.now() }; this.records.set(`${manifest.id}:${instanceId}`, record); return record; }
  update(appId: string, instanceId: string, patch: Partial<Omit<RuntimeInspectorRecord, "appId" | "instanceId">>): void { const key = `${appId}:${instanceId}`; const current = this.records.get(key); if (!current) throw new Error(`Unknown runtime instance ${key}`); this.records.set(key, { ...current, ...patch, updatedAt: Date.now() }); }
  remove(appId: string, instanceId: string): void { this.records.delete(`${appId}:${instanceId}`); }
  snapshot(): RuntimeInspectorRecord[] { return [...this.records.values()].map((record) => ({ ...record, capabilities: [...record.capabilities] })); }
}

export class InstanceRegistry {
  private readonly instances = new Map<string, Set<string>>();
  allocate(manifest: IntegratedMicroAppManifest, requested?: string): string { const current = this.instances.get(manifest.id) ?? new Set<string>(); const maximum = manifest.instancePolicy?.maximum ?? (manifest.instancePolicy?.multiple ? Number.POSITIVE_INFINITY : 1); if (current.size >= maximum) throw new Error(`Instance limit reached for ${manifest.id}`); const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${current.size + 1}`; const instanceId = requested ?? `${manifest.id}-${random}`; if (current.has(instanceId)) throw new Error(`Duplicate instance ${manifest.id}:${instanceId}`); current.add(instanceId); this.instances.set(manifest.id, current); return instanceId; }
  release(appId: string, instanceId: string): void { const current = this.instances.get(appId); current?.delete(instanceId); if (!current?.size) this.instances.delete(appId); }
}

export interface IframeModuleOptions { url: string; sandbox?: string[]; bridge?: HostBridge; targetOrigin?: string; readyTimeoutMs?: number }
export class IframeMicroAppModule implements MicroAppModule {
  private iframe?: HTMLIFrameElement; private listener?: (event: MessageEvent) => void;
  constructor(private readonly options: IframeModuleOptions) {}
  async mount(context: MicroAppMountContext): Promise<void> {
    if (typeof document === "undefined") throw new Error("Iframe isolation requires a browser"); if (this.iframe) throw new Error("Iframe microapp is already mounted");
    const iframe = document.createElement("iframe"); iframe.src = this.options.url; iframe.name = `${context.appId}:${context.instanceId}`; iframe.referrerPolicy = "no-referrer"; iframe.loading = "eager"; iframe.setAttribute("sandbox", (this.options.sandbox ?? ["allow-scripts", "allow-forms"]).join(" ")); this.iframe = iframe; context.target.appendChild(iframe);
    const origin = this.options.targetOrigin ?? new URL(this.options.url).origin;
    let mounted = false;
    const cleanupHandshake = () => { if (this.listener && typeof window !== "undefined") window.removeEventListener("message", this.listener); iframe.remove(); this.listener = undefined; this.iframe = undefined; };
    try {
      await new Promise<void>((resolve, reject) => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const fail = (error: Error) => { if (timeout) clearTimeout(timeout); cleanupHandshake(); reject(error); };
        timeout = setTimeout(() => fail(new Error(`Iframe ${context.appId} ready timeout`)), this.options.readyTimeoutMs ?? 10_000);
        this.listener = (event) => { if (event.source !== iframe.contentWindow || event.origin !== origin || typeof event.data !== "object" || event.data === null) return; const message = event.data as { type?: string; path?: string; topic?: string; payload?: unknown }; if (message.type === "camille:ready") { if (timeout) clearTimeout(timeout); iframe.contentWindow?.postMessage({ type: "camille:mount", appId: context.appId, instanceId: context.instanceId }, origin); mounted = true; resolve(); } else if (message.type === "camille:navigate" && message.path) void context.bridge.navigation?.go(message.path); else if (message.type === "camille:publish" && message.topic) context.bridge.events?.publish(message.topic, message.payload); };
        window.addEventListener("message", this.listener);
      });
    } catch (error) {
      if (!mounted) cleanupHandshake();
      throw error;
    }
    context.cleanup.add(() => this.unmount());
  }
  activate(): void { this.post("camille:activate"); } deactivate(): void { this.post("camille:deactivate"); } suspend(): void { this.post("camille:suspend"); } resume(): void { this.post("camille:resume"); }
  unmount(): void { this.post("camille:unmount"); if (this.listener && typeof window !== "undefined") window.removeEventListener("message", this.listener); this.iframe?.remove(); this.listener = undefined; this.iframe = undefined; }
  private post(type: string): void { if (!this.iframe) return; const origin = this.options.targetOrigin ?? new URL(this.options.url).origin; this.iframe.contentWindow?.postMessage({ type }, origin); }
}

export interface SsrDescriptor { appId: string; entry: string; hydration: "full" | "islands" | "none"; timeoutMs: number }
export function resolveSsrDescriptor(manifest: IntegratedMicroAppManifest): SsrDescriptor | undefined { const policy: SsrPolicy | undefined = manifest.ssr; if (!policy?.enabled) return undefined; if (!policy.entry) throw new Error(`SSR is enabled for ${manifest.id} without an entry`); const url = new URL(policy.entry); if (!(manifest.allowedOrigins ?? []).includes(url.origin)) throw new Error(`SSR entry origin is not allowed: ${url.origin}`); return { appId: manifest.id, entry: url.href, hydration: policy.hydration ?? "full", timeoutMs: policy.timeoutMs ?? 5000 }; }
export interface ServiceWorkerPolicy { cacheName: string; source: string }
export function createServiceWorkerPolicy(appId: string, version: string, policy: OfflineCachePolicy | undefined, immutableAssets: readonly string[]): ServiceWorkerPolicy | undefined {
  if (!policy?.enabled) return undefined; const cacheName = `camille:${appId}:${version}`; const assets = JSON.stringify(immutableAssets); const assetStrategy = policy.assetStrategy ?? "cache-first";
  const source = `const CACHE=${JSON.stringify(cacheName)};const ASSETS=${assets};const STRATEGY=${JSON.stringify(assetStrategy)};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('camille:${appId}:')&&k!==CACHE).map(k=>caches.delete(k))))));self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(!ASSETS.includes(u.href))return;e.respondWith(caches.open(CACHE).then(async c=>{const hit=await c.match(e.request);const refresh=async()=>{const response=await fetch(e.request);if(response.ok)c.put(e.request,response.clone());return response};if(STRATEGY==='cache-first'){if(hit)return hit;return refresh()}if(STRATEGY==='stale-while-revalidate'){if(hit){const update=refresh().catch(()=>undefined);e.waitUntil?.(update);return hit}return refresh()}return refresh().catch(error=>{if(hit)return hit;throw error})}))});`;
  return { cacheName, source };
}
