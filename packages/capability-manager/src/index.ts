import { declaredName, declaredTopic, type EmbeddedRouteState, type HostBridge, type LoggerCapability, type MicroAppInstanceIdentity, type MicroAppManifest } from "@camille/bridge-core";
import type { TopicEventBus } from "@camille/event-bus";
import type { NamespacedStateStore } from "@camille/state-bridge";
import type { PlatformServices } from "@camille/platform-services";
import type { PolicyRequest } from "@camille/policy-engine";

export interface RouteCapabilityDependencies {
  current(identity: MicroAppInstanceIdentity): EmbeddedRouteState;
  replace(identity: MicroAppInstanceIdentity, route: EmbeddedRouteState): void | Promise<void>;
  subscribe(identity: MicroAppInstanceIdentity, listener: (route: EmbeddedRouteState) => void): () => void;
}
export interface CapabilityDependencies {
  events: TopicEventBus;
  state: NamespacedStateStore;
  navigate(appId: string, path: string): void | Promise<void>;
  route?: RouteCapabilityDependencies;
  canAccess(permission?: string): boolean;
  theme: Readonly<Record<string, string>>;
  telemetry(appId: string, name: string, attributes?: Record<string, unknown>): void;
  logger: LoggerCapability;
  services?: PlatformServices;
  authorize?(request: PolicyRequest): void | Promise<void>;
  /**
   * Current tenant, used to partition events and state.
   *
   * Without it every tenant shares one event and state space, so a tenant switch that does not
   * reload the page leaks both. Resolved per scope so a host that switches tenants gets fresh
   * partitions rather than a stale one captured at construction.
   */
  partition?(): string | undefined;
}
export interface CapabilityScope { bridge: HostBridge; revoke(): void }
export class CapabilityManager {
  constructor(private readonly dependencies: CapabilityDependencies) {}
  createScope(manifest: MicroAppManifest, identity: MicroAppInstanceIdentity = { appId: manifest.id, instanceId: `${manifest.id}-1` }): CapabilityScope {
    // A manifest declares capabilities as { name, version }; the grant set is keyed by name.
    // Passing the descriptors through put objects in the set, so every lookup missed and a
    // validated manifest produced an empty bridge.
    const grants = new Set((manifest.capabilities ?? []).map(declaredName)); let revoked = false;
    const active = () => { if (revoked) throw new Error(`Capability scope for "${identity.appId}:${identity.instanceId}" is revoked`); };
    const owner = manifest.instancePolicy?.stateScope === "instance" ? `${identity.appId}:${identity.instanceId}` : identity.appId;
    const partition = this.dependencies.partition?.();
    // A manifest declares events as descriptors ({ topic, version, payloadSchema }), while a scope
    // is keyed by topic. Passing the descriptors straight through put objects in the allow-set, so
    // every declared topic was refused and the event capability never worked from a manifest.
    const topicsOf = (entries: readonly Parameters<typeof declaredTopic>[0][] | undefined): string[] => (entries ?? []).map(declaredTopic).filter(Boolean);
    const events = this.dependencies.events.createScope(owner, topicsOf(manifest.events?.publish), topicsOf(manifest.events?.subscribe), partition);
    const state = this.dependencies.state.createScope(owner, manifest.state?.read ?? [], manifest.state?.write ?? [], partition);
    const bridge: HostBridge = {};
    const record = (operation: string, attributes?: Record<string, unknown>) => this.dependencies.telemetry(identity.appId, `capability.${operation}`, { instanceId: identity.instanceId, ...attributes });
    if (grants.has("navigation")) bridge.navigation = { go: async (path) => { active(); if (!path.startsWith("/")) { record("navigation.rejected", { path }); throw new Error(`Navigation path must be absolute: "${path}"`); } record("navigation", { path }); await this.dependencies.navigate(identity.appId, path); } };
    const route = this.dependencies.route;
    if ((grants.has("route.read") || grants.has("route.write")) && route) bridge.route = {
      current: () => { active(); if (!grants.has("route.read")) throw new Error("route.read capability is not granted"); return route.current(identity); },
      replace: async (next) => { active(); if (!grants.has("route.write")) throw new Error("route.write capability is not granted"); await route.replace(identity, next); record("route.replace", { path: next.path }); },
      subscribe: (listener) => { active(); if (!grants.has("route.read")) throw new Error("route.read capability is not granted"); return route.subscribe(identity, listener); }
    };
    if (grants.has("events.publish") || grants.has("events.subscribe")) bridge.events = { publish: (topic, payload) => { active(); if (!grants.has("events.publish")) { record("events.publish.rejected", { topic }); throw new Error("events.publish capability is not granted"); } events.publish(topic, payload); record("events.publish", { topic }); }, subscribe: (topic, listener) => { active(); if (!grants.has("events.subscribe")) { record("events.subscribe.rejected", { topic }); throw new Error("events.subscribe capability is not granted"); } record("events.subscribe", { topic }); return events.subscribe(topic, listener); } };
    if (grants.has("state.read") || grants.has("state.write")) bridge.state = { read: <T>(namespace: string, key: string) => { active(); if (!grants.has("state.read")) throw new Error("state.read capability is not granted"); return state.read<T>(namespace, key); }, write: (namespace, key, value) => { active(); if (!grants.has("state.write")) throw new Error("state.write capability is not granted"); state.write(namespace, key, value); }, subscribe: (namespace, listener) => { active(); if (!grants.has("state.read")) throw new Error("state.read capability is not granted"); return state.subscribe(namespace, listener); } };
    if (grants.has("theme.read")) bridge.theme = { read: () => { active(); return this.dependencies.theme; } };
    if (grants.has("telemetry.emit")) bridge.telemetry = { emit: (name, attributes) => { active(); this.dependencies.telemetry(identity.appId, name, { instanceId: identity.instanceId, ...attributes }); } };
    if (grants.has("logger")) bridge.logger = { info: (message, attributes) => { active(); this.dependencies.logger.info(message, { appId: identity.appId, instanceId: identity.instanceId, ...attributes }); }, error: (message, attributes) => { active(); this.dependencies.logger.error(message, { appId: identity.appId, instanceId: identity.instanceId, ...attributes }); } };
    const services = this.dependencies.services;
    const authorized = async (capability: string, action: string, resource: string) => { active(); try { await this.dependencies.authorize?.({ appId: identity.appId, capability, action, resource }); record(`${capability}.${action}`, { resource }); } catch (error) { record(`${capability}.${action}.rejected`, { resource, error: error instanceof Error ? error.message : String(error) }); throw error; } };
    if (grants.has("http") && services) bridge.http = { request: async (input, init) => { const base = typeof location === "undefined" ? "https://camille.invalid" : location.origin; await authorized("http", (init?.method ?? "GET").toUpperCase(), new URL(input, base).origin); return services.http.request(input, init); } };
    if (grants.has("storage") && services) bridge.storage = { get: async (namespace, key) => { await authorized("storage", "get", namespace); return services.storage.get(namespace, key); }, set: async (namespace, key, value) => { await authorized("storage", "set", namespace); services.storage.set(namespace, key, value); }, remove: async (namespace, key) => { await authorized("storage", "remove", namespace); services.storage.remove(namespace, key); } };
    if (grants.has("dialog") && services) bridge.dialog = { confirm: async (message) => { await authorized("dialog", "confirm", "host"); return services.dialog.confirm(message); } };
    if (grants.has("notification") && services) bridge.notification = { show: async (message) => { await authorized("notification", "show", "host"); services.notification.show(message); } };
    if (grants.has("i18n") && services) bridge.i18n = { translate: async (key) => { await authorized("i18n", "translate", key); return services.i18n.translate(key); } };
    if (grants.has("config") && services) bridge.config = { get: async (key) => { await authorized("config", "get", key); return services.config.get(key); } };
    if (grants.has("feature-flags") && services) bridge.featureFlags = { enabled: async (key) => { await authorized("feature-flags", "read", key); return services.featureFlags.enabled(key); } };
    return { bridge, revoke: () => { if (!revoked) { revoked = true; events.revoke(); state.revoke(); } } };
  }
}
