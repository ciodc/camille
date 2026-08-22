import type { IsolationMode } from "@camille/schema-core";
/**
 * A declared event topic.
 *
 * The JSON Schema requires descriptors ({ topic, version, payloadSchema }); this type said
 * `string[]`, so the two sources of truth disagreed and the capability layer silently refused
 * every manifest-declared topic. Bare strings stay accepted for hosts that build manifests by hand.
 */
/**
 * A declared capability. The JSON Schema requires `{ name, version }`; bare names stay accepted for
 * hosts that build manifests by hand.
 */
export type CapabilityDeclaration = CapabilityName | { name: CapabilityName; version?: string };

/** Declared isolation. The JSON Schema requires `{ mode, ... }`; a bare mode stays accepted. */
export type IsolationDeclaration = IsolationMode | { mode: IsolationMode; sandbox?: readonly string[]; credentialMode?: "omit" | "same-origin" | "include"; originMode?: "same-origin" | "cross-origin" };

export type EventTopicDeclaration = string | { topic: string; version?: string; payloadSchema?: Record<string, unknown> };

/** Reads a declaration that may be a bare name or a versioned descriptor. */
export function declaredName(entry: CapabilityDeclaration): CapabilityName { return typeof entry === "string" ? entry : entry.name; }
export function declaredTopic(entry: EventTopicDeclaration): string { return typeof entry === "string" ? entry : entry.topic; }
export function declaredIsolationMode(entry: IsolationDeclaration | undefined): IsolationMode { return entry === undefined ? "shadow-dom" : typeof entry === "string" ? entry : entry.mode; }

export type CapabilityName = "navigation" | "events.publish" | "events.subscribe" | "state.read" | "state.write" | "theme.read" | "telemetry.emit" | "logger" | "http" | "storage" | "dialog" | "notification" | "i18n" | "config" | "feature-flags" | "route.read" | "route.write";
export interface MicroAppRoute { path: `/${string}`; title: string; permission?: string; redirectTo?: `/${string}` }
export type RuntimeCachePolicy = "retain" | "unmount" | "retain-dom" | "retain-runtime" | "snapshot-state";
export interface MicroAppManifest { id: string; version: string; entry: string; framework: "react" | "vue" | "angular" | "other"; routes: MicroAppRoute[]; capabilities: readonly CapabilityDeclaration[]; events?: { publish?: readonly EventTopicDeclaration[]; subscribe?: readonly EventTopicDeclaration[] }; state?: { read?: string[]; write?: string[] }; cachePolicy?: RuntimeCachePolicy; isolation?: IsolationDeclaration; instancePolicy?: { multiple?: boolean; maximum?: number; stateScope?: "application" | "instance" } }
export interface NavigationCapability { go(path: string): Promise<void> }
export interface EmbeddedRouteState { path: string; query?: Record<string, string>; hash?: string }
export interface RouteCapability { current(): EmbeddedRouteState; replace(route: EmbeddedRouteState): Promise<void>; subscribe(listener: (route: EmbeddedRouteState) => void): () => void }
export interface EventCapability { publish(topic: string, payload: unknown): void; subscribe(topic: string, listener: (payload: unknown) => void): () => void }
export interface StateCapability { read<T = unknown>(namespace: string, key: string): T | undefined; write(namespace: string, key: string, value: unknown): void; subscribe(namespace: string, listener: () => void): () => void }
export interface ThemeCapability { read(): Readonly<Record<string, string>> }
export interface TelemetryCapability { emit(name: string, attributes?: Record<string, unknown>): void }
export interface LoggerCapability { info(message: string, attributes?: Record<string, unknown>): void; error(message: string, attributes?: Record<string, unknown>): void }
export interface HttpCapability { request(input: string, init?: RequestInit): Promise<unknown> }
export interface StorageCapability { get(namespace: string, key: string): Promise<unknown>; set(namespace: string, key: string, value: unknown): Promise<void>; remove(namespace: string, key: string): Promise<void> }
export interface DialogCapability { confirm(message: string): Promise<boolean> }
export interface NotificationCapability { show(message: string): Promise<void> }
export interface I18nCapability { translate(key: string): Promise<string> }
export interface ConfigCapability { get(key: string): Promise<unknown> }
export interface FeatureFlagCapability { enabled(key: string): Promise<boolean> }
export interface HostBridge { navigation?: NavigationCapability; route?: RouteCapability; events?: EventCapability; state?: StateCapability; theme?: ThemeCapability; telemetry?: TelemetryCapability; logger?: LoggerCapability; http?: HttpCapability; storage?: StorageCapability; dialog?: DialogCapability; notification?: NotificationCapability; i18n?: I18nCapability; config?: ConfigCapability; featureFlags?: FeatureFlagCapability }
export interface CleanupRegistry { add(cleanup: () => void | Promise<void>): void }
export interface MicroAppInstanceIdentity { appId: string; instanceId: string }
export interface MicroAppMountContext extends MicroAppInstanceIdentity { target: HTMLElement; shadowRoot: ShadowRoot; bridge: HostBridge; cleanup: CleanupRegistry }
export interface MicroAppModule {
  bootstrap?(): void | Promise<void>;
  mount(context: MicroAppMountContext): void | Promise<void>;
  activate?(): void | Promise<void>;
  deactivate?(): void | Promise<void>;
  suspend?(): void | Promise<void>;
  resume?(): void | Promise<void>;
  snapshot?(): unknown | Promise<unknown>;
  restore?(state: unknown): void | Promise<void>;
  unmount(): void | Promise<void>;
}
export type { IntegratedMicroAppManifest, IntegratedCapabilityName, VersionedCapability, IntegratedRoute, EventContract, IntegrityMetadata, IntegratedEntryType, FederationRemoteType, ModuleFederationDescriptor, IsolationMode, IsolationPolicy, RoutingPolicy, PrefetchPolicy, SharedDependencyPolicy, InstancePolicy, ExtendedCachePolicy, CompositionPolicy, RuntimeBudgetPolicy, CompatibilityPolicyDescriptor, RolloutPolicy, SsrPolicy, OfflineCachePolicy } from "@camille/schema-core";
