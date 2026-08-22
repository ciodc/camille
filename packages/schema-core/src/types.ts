export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface ComponentSchema {
  type: string;
  id?: string;
  props?: Record<string, JsonValue>;
  children?: ComponentSchema[];
  permission?: string;
  dataSource?: { name: string; params?: Record<string, JsonValue> };
}

export interface RouteSchema {
  path: `/${string}`;
  title?: string;
  requiredPermissions?: string[];
  root: ComponentSchema;
}

export interface MicroAppSchema {
  schemaVersion: "1.0.0";
  id: string;
  version: string;
  name?: string;
  routes: RouteSchema[];
}

export type IntegratedCapabilityName =
  | "navigation" | "events.publish" | "events.subscribe"
  | "state.read" | "state.write" | "theme.read"
  | "telemetry.emit" | "logger" | "http" | "storage"
  | "dialog" | "notification" | "i18n" | "config" | "feature-flags"
  | "route.read" | "route.write";

export interface VersionedCapability { name: IntegratedCapabilityName; version: `${number}.${number}` }
export interface IntegratedRoute { path: `/${string}`; title: string; permission?: string; redirectTo?: `/${string}` }
export interface EventContract { topic: string; payloadSchema: Record<string, unknown>; version?: `${number}.${number}` }
export interface IntegrityMetadata { algorithm: "sha256" | "sha384" | "sha512"; digest: string }
export type IntegratedEntryType = "module" | "html";
export type FederationRemoteType = "script" | "module";
export interface ModuleFederationDescriptor {
  remoteName: string;
  exposedModule: `./${string}`;
  remoteEntry?: string;
  remoteType?: FederationRemoteType;
  shareScope?: string;
  integrity?: IntegrityMetadata;
  /** Integrity metadata for every non-entry module imported by an ESM container. */
  moduleIntegrity?: Record<string, IntegrityMetadata>;
}

export type IsolationMode = "shadow-dom" | "light-dom" | "iframe";
export interface IsolationPolicy {
  mode: IsolationMode;
  sandbox?: string[];
  credentialMode?: "omit" | "same-origin" | "include";
  originMode?: "same-origin" | "cross-origin";
}
export type EmbeddedRoutingMode = "host" | "memory" | "hash" | "query-sync" | "iframe-history";
export interface RoutingPolicy { mode: EmbeddedRoutingMode; basePath?: `/${string}`; sync?: "none" | "path" | "query"; deepLink?: boolean }
export type PrefetchStrategy = "none" | "idle" | "visible" | "hover" | "route-predictive" | "eager";
export interface PrefetchPolicy {
  strategy: PrefetchStrategy;
  network?: { disableOnSaveData?: boolean; minimumEffectiveType?: "2g" | "3g" | "4g" };
  budget?: { maxBytes?: number; maxConcurrent?: number };
  prewarmContainer?: boolean;
}
export interface SharedDependencyPolicy {
  requiredVersion?: string;
  singleton?: boolean;
  strictVersion?: boolean;
  fallback?: "bundle" | "reject";
}
export interface InstancePolicy { multiple?: boolean; maximum?: number; stateScope?: "application" | "instance" }
export type ExtendedCachePolicy = "unmount" | "retain" | "retain-dom" | "retain-runtime" | "snapshot-state";
export interface CompositionPolicy { allowChildren?: boolean; allowedChildren?: string[]; maximumDepth?: number }
export interface RuntimeBudgetPolicy {
  htmlBytes?: number; remoteEntryBytes?: number; initialJsBytes?: number; initialCssBytes?: number;
  requestCount?: number; mountMs?: number; activateMs?: number; deactivateMs?: number; unmountMs?: number;
  longTaskMs?: number; heapGrowthBytes?: number; activeTimers?: number; activeListeners?: number;
}
export interface CompatibilityPolicyDescriptor {
  manifest?: "none" | "backward" | "forward" | "full";
  events?: "none" | "backward" | "forward" | "full";
  capabilities?: "none" | "backward" | "forward" | "full";
  deprecatedAfter?: string;
}
export interface RolloutPolicy {
  channel?: string;
  canaryPercent?: number;
  fallbackVersion?: `${number}.${number}.${number}`;
  tenantOverrides?: Record<string, `${number}.${number}.${number}`>;
  killSwitch?: boolean;
}
export interface SsrPolicy { enabled: boolean; entry?: string; hydration?: "full" | "islands" | "none"; timeoutMs?: number }
export interface OfflineCachePolicy { enabled: boolean; manifestStrategy?: "network-first" | "stale-while-revalidate"; assetStrategy?: "cache-first" | "stale-while-revalidate"; maxAgeSeconds?: number; lastKnownGood?: boolean }

export interface IntegratedMicroAppManifest {
  manifestVersion: "1.0.0";
  id: string;
  version: `${number}.${number}.${number}`;
  runtimeRange: string;
  framework: "react" | "vue" | "angular" | "other";
  entry: string;
  entryType?: IntegratedEntryType;
  federation?: ModuleFederationDescriptor;
  routes: IntegratedRoute[];
  capabilities: VersionedCapability[];
  events?: { publish?: EventContract[]; subscribe?: EventContract[] };
  state?: { read?: string[]; write?: string[] };
  services?: string[];
  permissions?: string[];
  allowedOrigins?: string[];
  integrity?: IntegrityMetadata;
  /** Integrity metadata for every non-entry module in a code-split ESM graph. */
  moduleIntegrity?: Record<string, IntegrityMetadata>;
  isolation?: IsolationPolicy;
  routing?: RoutingPolicy;
  prefetch?: PrefetchPolicy;
  sharedDependencies?: Record<string, SharedDependencyPolicy>;
  instancePolicy?: InstancePolicy;
  cachePolicy?: ExtendedCachePolicy;
  composition?: CompositionPolicy;
  budgets?: RuntimeBudgetPolicy;
  compatibility?: CompatibilityPolicyDescriptor;
  rollout?: RolloutPolicy;
  ssr?: SsrPolicy;
  offlineCache?: OfflineCachePolicy;
}

export interface ValidationIssue { path: string; message: string; keyword: string }
export type ValidationResult = { ok: true; value: MicroAppSchema } | { ok: false; errors: ValidationIssue[] };
export type IntegratedManifestValidationResult = { ok: true; value: IntegratedMicroAppManifest } | { ok: false; errors: ValidationIssue[] };
