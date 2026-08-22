import type { CleanupRegistry, HostBridge, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import type { RemotePageModule } from "@camille/contracts";
import { PermissionEngine, type PermissionSubject } from "@camille/permission-engine";
import type { IntegratedMicroAppManifest, VersionedCapability } from "@camille/schema-core";

export type RegistrationUnit = "remote-app" | "remote-page" | "schema-page";
export type InstanceState = "idle" | "loading" | "mounting" | "active" | "inactive" | "suspended" | "unmounted" | "destroyed";
export interface RuntimeDiagnostic { code: string; appId?: string; instanceId?: string; route?: string; stage: string; retryable: boolean; timestamp: string; message: string; cause?: unknown }
export interface RouterAdapter { navigate(path: string): void | Promise<void>; onChange?(listener: (path: string) => void): () => void }
export interface ManifestLoader { load(url: string, signal?: AbortSignal): Promise<IntegratedMicroAppManifest> }
export interface ApplicationModuleLoader { load(manifest: IntegratedMicroAppManifest, signal?: AbortSignal): Promise<MicroAppModule> }
export interface PageManifestLoader { load(url: string, signal?: AbortSignal): Promise<RemotePageManifest> }
export interface RemotePageLoader { load(entry: RemotePageEntry, signal?: AbortSignal): Promise<RemotePageModule> }
export interface RuntimeOptions {
  router?: RouterAdapter;
  permissions?: PermissionEngine | PermissionSubject;
  supportedCapabilities?: VersionedCapability[];
  manifestLoader?: ManifestLoader;
  moduleLoader?: ApplicationModuleLoader;
  pageManifestLoader?: PageManifestLoader;
  pageLoader?: RemotePageLoader;
  target?(route: `/${string}`): HTMLElement | undefined;
  bridge?: HostBridge;
  diagnostics?(diagnostic: RuntimeDiagnostic): void;
}
export interface RegisterPageDescriptor { id?: string; route: `/${string}`; permission?: string; manifest?: string | RemotePageManifest; entry?: RemotePageEntry; mount?: RemotePageModule["mount"]; unmount?: RemotePageModule["unmount"] }
export interface RemotePageEntry { type: "remote-page"; script: string; styles?: string[]; export?: string; integrity: { script: string; styles?: Record<string, string> } }
export interface RemotePageManifest { id: string; version?: string; route: `/${string}`; permission?: string; entry: RemotePageEntry; routes?: { path: `/${string}`; permission?: string }[] }

type LoadableModule = MicroAppModule | RemotePageModule;
interface Registration { unit: RegistrationUnit; id: string; route: `/${string}`; permission?: string; manifest?: IntegratedMicroAppManifest; snapshot?: unknown; load(signal: AbortSignal): Promise<LoadableModule> }
interface RuntimeInstance { appId: string; instanceId: string; route: `/${string}`; state: InstanceState; target: HTMLElement; abort: AbortController; module?: LoadableModule; cleanups: Array<() => void | Promise<void>>; operation: Promise<void>; cleanup?: Promise<void> }
const DEFAULT_CAPS: VersionedCapability[] = ["navigation","events.publish","events.subscribe","state.read","state.write","theme.read","telemetry.emit","logger","http","storage","dialog","notification","i18n","config","feature-flags","route.read","route.write"].map((name) => ({ name: name as VersionedCapability["name"], version: "1.0" }));

export class CamilleRuntimeError extends Error {
  constructor(readonly diagnostic: RuntimeDiagnostic) { super(`${diagnostic.code}: ${diagnostic.message}`, { cause: diagnostic.cause }); this.name = "CamilleRuntimeError"; }
}

export function createCamille(options: RuntimeOptions = {}): ApplicationController { return new ApplicationController(options); }

export class ApplicationController {
  private readonly permissions: PermissionEngine;
  private readonly supported = new Map<string, string>();
  private readonly registrations = new Map<string, Registration>();
  private readonly instances = new Map<string, RuntimeInstance>();
  private readonly lastStates = new Map<string, InstanceState>();
  private readonly disposers: Array<() => void> = [];
  private queue: Promise<unknown> = Promise.resolve();
  private pendingAbort?: AbortController;
  private activeRoute?: `/${string}`;
  private committingRoute?: `/${string}`;
  private destroyed = false;
  private seq = 0;
  private transitionRequest = 0;

  constructor(private readonly options: RuntimeOptions = {}) {
    this.permissions = options.permissions instanceof PermissionEngine ? options.permissions : new PermissionEngine(options.permissions ?? { permissions: [] });
    for (const capability of options.supportedCapabilities ?? DEFAULT_CAPS) this.supported.set(capability.name, capability.version);
    this.disposers.push(this.permissions.onChange(() => {
      if (this.destroyed) return;
      this.pendingAbort?.abort(this.error("PERMISSION_CHANGED", "authorization", "Permission subject changed", true));
      void this.enqueue(() => this.enforcePermissions()).catch((cause) => this.emit("PERMISSION_ENFORCEMENT_FAILED", "authorization", "Permission enforcement failed", true, undefined, undefined, undefined, cause));
    }));
    const removeRouteListener = options.router?.onChange?.((path) => {
      if (this.destroyed) return;
      const route = canonicalPath(path);
      if (route === this.committingRoute || route === this.activeRoute) return;
      this.pendingAbort?.abort(this.error("NAVIGATION_SUPERSEDED", "routing", `Navigation to ${route} superseded an in-flight transition`, true, undefined, undefined, route));
      void this.enqueue(() => this.transition(route, false, false)).catch((cause) => this.emit("ROUTER_SYNC_FAILED", "routing", `Router synchronization failed for ${route}`, true, undefined, undefined, route, cause));
    });
    if (removeRouteListener) this.disposers.push(removeRouteListener);
  }

  async registerApp(input: IntegratedMicroAppManifest | string): Promise<void> {
    this.assertAlive();
    let manifest: IntegratedMicroAppManifest;
    if (typeof input === "string") {
      if (!this.options.manifestLoader) throw this.error("MANIFEST_LOADER_UNCONFIGURED", "manifest", `No manifest loader configured for ${input}`, false);
      manifest = await this.options.manifestLoader.load(input);
    } else manifest = input;
    validateCapabilities(manifest.capabilities, this.supported);
    validateManifestRoutes(manifest);
    if (!this.options.moduleLoader) throw this.error("MODULE_LOADER_UNCONFIGURED", "loading", `No application module loader configured for ${manifest.id}`, false, manifest.id);
    for (const route of manifest.routes) this.add({ unit: "remote-app", id: manifest.id, route: route.path, permission: route.permission, manifest, load: (signal) => this.options.moduleLoader!.load(manifest, signal) });
  }

  async registerPage(descriptor: RegisterPageDescriptor): Promise<void> {
    this.assertAlive();
    let manifest: RemotePageManifest | undefined;
    if (typeof descriptor.manifest === "string") {
      if (!this.options.pageManifestLoader) throw this.error("PAGE_MANIFEST_LOADER_UNCONFIGURED", "manifest", `No page manifest loader configured for ${descriptor.manifest}`, false);
      manifest = await this.options.pageManifestLoader.load(descriptor.manifest);
    } else manifest = descriptor.manifest;
    const route = manifest?.route ?? descriptor.route;
    if (manifest && descriptor.route !== manifest.route) throw this.error("REMOTE_PAGE_ROUTE_MISMATCH", "validation", `Descriptor route ${descriptor.route} does not match manifest route ${manifest.route}`, false, manifest.id, undefined, descriptor.route);
    if (manifest?.routes && (manifest.routes.length !== 1 || manifest.routes[0]?.path !== route)) throw this.error("REMOTE_PAGE_ROUTE_COUNT", "validation", "registerPage accepts exactly one declared route", false, manifest.id, undefined, route);
    const entry = descriptor.entry ?? manifest?.entry;
    if (entry) validateRemotePageEntry(entry);
    if (entry && !this.options.pageLoader) throw this.error("PAGE_LOADER_UNCONFIGURED", "loading", `No remote page loader configured for ${entry.script}`, false, manifest?.id, undefined, route);
    const id = descriptor.id ?? manifest?.id ?? (route.slice(1).replace(/[^a-z0-9-]/gi, "-") || "page");
    const load = entry
      ? (signal: AbortSignal) => this.options.pageLoader!.load(entry, signal)
      : async () => ({ mount: descriptor.mount ?? (() => undefined), unmount: descriptor.unmount ?? (() => undefined) });
    this.add({ unit: "remote-page", id, route, permission: descriptor.permission ?? manifest?.permission ?? manifest?.routes?.[0]?.permission, load });
  }

  accessibleRoutes(): string[] { return [...this.registrations.values()].filter((registration) => this.permissions.has(registration.permission ?? "")).map((registration) => registration.route); }

  async navigate(path: string): Promise<void> {
    this.assertAlive();
    const route = canonicalPath(path);
    const request = ++this.transitionRequest;
    this.pendingAbort?.abort(this.error("NAVIGATION_SUPERSEDED", "routing", `Navigation to ${route} superseded an in-flight transition`, true, undefined, undefined, route));
    await this.enqueue(() => { if (request !== this.transitionRequest) throw this.error("NAVIGATION_SUPERSEDED", "routing", `Navigation to ${route} was superseded`, true, undefined, undefined, route); return this.transition(route, true, false); });
  }

  async mount(path: string, target: HTMLElement): Promise<void> {
    this.assertAlive();
    const route = canonicalPath(path);
    const request = ++this.transitionRequest;
    this.pendingAbort?.abort(this.error("MOUNT_SUPERSEDED", "mounting", `Mount for ${route} superseded an in-flight transition`, true, undefined, undefined, route));
    await this.enqueue(() => { if (request !== this.transitionRequest) throw this.error("MOUNT_SUPERSEDED", "mounting", `Mount for ${route} was superseded`, true, undefined, undefined, route); return this.transition(route, false, true, target); });
  }

  async leave(path?: string): Promise<void> {
    this.assertAlive();
    const route = path ? canonicalPath(path) : undefined;
    this.pendingAbort?.abort(this.error("LIFECYCLE_CANCELLED", "cleanup", "Pending lifecycle operation was cancelled", true, undefined, undefined, route));
    await this.enqueue(() => this.leaveInternal(route));
  }

  async updatePermissions(subject: PermissionSubject): Promise<void> {
    this.assertAlive();
    this.permissions.replaceSubject(subject);
    await this.queue;
  }

  getInstanceState(appId: string): InstanceState | undefined {
    const live = [...this.instances.values()].filter((instance) => instance.appId === appId).at(-1);
    return live?.state ?? this.lastStates.get(appId);
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pendingAbort?.abort(this.error("RUNTIME_DESTROYED", "cleanup", "Runtime was destroyed", false));
    for (const dispose of this.disposers.splice(0)) { try { dispose(); } catch (cause) { this.emit("SUBSCRIPTION_DISPOSE_FAILED", "cleanup", "Runtime subscription disposal failed", false, undefined, undefined, undefined, cause); } }
    await this.enqueue(() => this.leaveInternal());
    this.registrations.clear();
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  private async transition(route: `/${string}`, commitRouter: boolean, replace: boolean, suppliedTarget?: HTMLElement): Promise<void> {
    const registration = this.registration(route);
    if (!replace && this.activeRoute === route && [...this.instances.values()].some((instance) => instance.route === route && instance.state === "active")) return;
    if (commitRouter && this.options.router) {
      this.committingRoute = route;
      try { await this.options.router.navigate(route); } finally { this.committingRoute = undefined; }
    }
    await this.activate(registration, suppliedTarget ?? this.options.target?.(route), replace);
  }

  private registration(route: `/${string}`): Registration {
    const registration = this.registrations.get(route);
    if (!registration) throw this.error("ROUTE_NOT_DECLARED", "routing", `Route ${route} is not declared`, false, undefined, undefined, route);
    if (registration.permission && !this.permissions.has(registration.permission)) throw this.error("ROUTE_UNAUTHORIZED", "authorization", `Route ${route} is not authorized`, false, registration.id, undefined, route);
    return registration;
  }

  private add(registration: Registration): void {
    if (this.registrations.has(registration.route)) throw this.error("ROUTE_DUPLICATE", "validation", `Duplicate route ${registration.route}`, false, registration.id, undefined, registration.route);
    this.registrations.set(registration.route, registration);
  }

  private async activate(registration: Registration, target: HTMLElement | undefined, replace: boolean): Promise<void> {
    if (!target) throw this.error("MOUNT_TARGET_MISSING", "mounting", `No mount target is available for ${registration.route}`, false, registration.id, undefined, registration.route);
    const reusable = [...this.instances.values()].find((instance) => instance.route === registration.route && (instance.state === "inactive" || instance.state === "suspended"));
    for (const instance of [...this.instances.values()]) {
      if (instance === reusable || instance.state === "destroyed" || instance.state === "inactive") continue;
      if (replace && instance.route === registration.route) await this.cleanup(instance);
      else if (instance.route !== registration.route) await this.deactivateForNavigation(instance);
    }
    if (reusable) {
      if (reusable.state === "suspended") await (reusable.module as MicroAppModule | undefined)?.resume?.(); else await reusable.module?.activate?.();
      reusable.target.hidden = false; reusable.state = "active"; this.activeRoute = reusable.route; this.lastStates.set(reusable.appId, "active"); return;
    }
    const abort = new AbortController(); this.pendingAbort = abort;
    const instance: RuntimeInstance = { appId: registration.id, instanceId: `${registration.id}-${++this.seq}`, route: registration.route, state: "loading", target, abort, cleanups: [], operation: Promise.resolve() };
    this.instances.set(instance.instanceId, instance);
    instance.operation = (async () => {
      const module = await registration.load(abort.signal);
      if (abort.signal.aborted) throw abort.signal.reason ?? this.error("LIFECYCLE_CANCELLED", "loading", "Obsolete load was cancelled", true, registration.id, instance.instanceId, registration.route);
      instance.module = module; instance.state = "mounting";
      const cleanup: CleanupRegistry = { add: (dispose) => instance.cleanups.push(dispose) };
      const context = { appId: registration.id, instanceId: instance.instanceId, route: registration.route, signal: abort.signal, target, cleanup, bridge: this.options.bridge ?? {}, shadowRoot: (target as HTMLElement & { shadowRoot?: ShadowRoot }).shadowRoot } as MicroAppMountContext & { route: string; signal: AbortSignal };
      await module.mount(context);
      if (abort.signal.aborted) throw abort.signal.reason ?? this.error("LIFECYCLE_CANCELLED", "mounting", "Obsolete mount was cancelled", true, registration.id, instance.instanceId, registration.route);
      if (registration.snapshot !== undefined) { await module.restore?.(registration.snapshot); registration.snapshot = undefined; }
      await module.activate?.();
      instance.state = "active"; this.activeRoute = registration.route; this.lastStates.set(instance.appId, "active");
    })();
    try { await instance.operation; }
    catch (cause) { await this.cleanup(instance, cause); throw cause; }
    finally { if (this.pendingAbort === abort) this.pendingAbort = undefined; }
  }

  private async deactivateForNavigation(instance: RuntimeInstance): Promise<void> {
    if (instance.state !== "active") return;
    const registration = this.registrations.get(instance.route);
    const policy = registration?.manifest?.cachePolicy ?? "unmount";
    if (policy === "unmount") { await this.cleanup(instance); return; }
    if (policy === "retain-runtime") { await (instance.module as MicroAppModule | undefined)?.suspend?.(); instance.state = "suspended"; }
    else {
      await instance.module?.deactivate?.(); instance.state = "inactive";
      if (policy === "snapshot-state") { registration!.snapshot = await instance.module?.snapshot?.(); await this.cleanup(instance); }
      else if (policy === "retain-dom") instance.target.hidden = true;
    }
    if (this.activeRoute === instance.route) this.activeRoute = undefined;
    this.lastStates.set(instance.appId, instance.state);
  }

  private async cleanup(instance: RuntimeInstance, primary?: unknown): Promise<void> {
    if (instance.cleanup) return instance.cleanup;
    instance.cleanup = (async () => {
      instance.abort.abort();
      const failures: unknown[] = [];
      if (instance.state === "active") { try { await instance.module?.deactivate?.(); } catch (cause) { failures.push(cause); } }
      try { await instance.module?.unmount?.(); } catch (cause) { failures.push(cause); }
      for (const dispose of instance.cleanups.splice(0).reverse()) { try { await dispose(); } catch (cause) { failures.push(cause); } }
      instance.state = "destroyed"; this.lastStates.set(instance.appId, "destroyed"); this.instances.delete(instance.instanceId);
      if (this.activeRoute === instance.route) this.activeRoute = undefined;
      if (primary || failures.length) this.emit(failures.length ? "LIFECYCLE_CLEANUP_FAILED" : "LIFECYCLE_CLEANED", "cleanup", failures.length ? "Instance cleanup completed with failures" : "Instance cleaned after failure", false, instance.appId, instance.instanceId, instance.route, { primary, secondary: failures });
    })();
    return instance.cleanup;
  }

  private async leaveInternal(route?: `/${string}`): Promise<void> {
    const instances = [...this.instances.values()].filter((instance) => !route || instance.route === route);
    for (const instance of instances) await this.cleanup(instance);
  }

  private async enforcePermissions(): Promise<void> {
    for (const instance of [...this.instances.values()]) {
      const registration = this.registrations.get(instance.route);
      if (registration?.permission && !this.permissions.has(registration.permission)) {
        const reason = this.error("PERMISSION_REVOKED", "authorization", `Permission revoked for ${instance.route}`, false, instance.appId, instance.instanceId, instance.route);
        await this.cleanup(instance, reason);
      }
    }
  }

  private assertAlive(): void { if (this.destroyed) throw this.error("RUNTIME_DESTROYED", "runtime", "Runtime has been destroyed", false); }
  private emit(code: string, stage: string, message: string, retryable: boolean, appId?: string, instanceId?: string, route?: string, cause?: unknown): RuntimeDiagnostic { const diagnostic = { code, appId, instanceId, route, stage, retryable, timestamp: new Date().toISOString(), message, cause }; this.options.diagnostics?.(diagnostic); return diagnostic; }
  private error(code: string, stage: string, message: string, retryable: boolean, appId?: string, instanceId?: string, route?: string, cause?: unknown): CamilleRuntimeError { return new CamilleRuntimeError(this.emit(code, stage, message, retryable, appId, instanceId, route, cause)); }
}

function canonicalPath(path: string): `/${string}` { const url = new URL(path, "https://camille.invalid"); return url.pathname as `/${string}`; }
function validateCapabilities(capabilities: VersionedCapability[], supported: Map<string, string>): void { for (const capability of capabilities) if (supported.get(capability.name) !== capability.version) throw new Error(`CAPABILITY_UNSUPPORTED: ${capability.name}@${capability.version}`); }
function validateManifestRoutes(manifest: IntegratedMicroAppManifest): void { const seen = new Set<string>(); for (const route of manifest.routes) { if (seen.has(route.path)) throw new Error(`ROUTE_DUPLICATE: ${route.path}`); seen.add(route.path); if (route.permission && (!manifest.permissions || !manifest.permissions.includes(route.permission))) throw new Error(`MANIFEST_PERMISSION_UNDECLARED: ${route.permission}`); if (route.redirectTo && !manifest.routes.some((candidate) => candidate.path === route.redirectTo)) throw new Error(`REDIRECT_TARGET_MISSING: ${route.redirectTo}`); } }
function validateRemotePageEntry(entry: RemotePageEntry): void { if (entry.type !== "remote-page") throw new Error("REMOTE_PAGE_ENTRY_TYPE"); if (!entry.script || !entry.integrity?.script) throw new Error("REMOTE_PAGE_SCRIPT_INTEGRITY"); for (const style of entry.styles ?? []) if (!entry.integrity.styles?.[style]) throw new Error(`REMOTE_PAGE_STYLE_INTEGRITY: ${style}`); }
