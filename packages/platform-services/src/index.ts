import type { PolicyRequest } from "@camille/policy-engine";
type Authorize = (request: PolicyRequest) => void | Promise<void>;
/** Minimal synchronous key/value surface, satisfied by localStorage, sessionStorage, or a host equivalent. */
export interface PersistentKeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Optional enumeration, used by storage.clear(). localStorage is adapted by {@link browserKeyValueStore}. */
  keys?(): Iterable<string>;
}

/** Adapts localStorage or sessionStorage, adding the key enumeration `clear()` needs. */
export function browserKeyValueStore(storage: Storage): PersistentKeyValueStore {
  return {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => storage.setItem(key, value),
    removeItem: (key) => storage.removeItem(key),
    keys: () => Array.from({ length: storage.length }, (_value, index) => storage.key(index)).filter((key): key is string => key !== null)
  };
}
/** In-memory backing used when the host supplies no durable store. Values do not survive a reload. */
export class MemoryKeyValueStore implements PersistentKeyValueStore {
  private readonly values = new Map<string, string>();
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void { this.values.set(key, value); }
  removeItem(key: string): void { this.values.delete(key); }
  keys(): Iterable<string> { return [...this.values.keys()]; }
}
export interface PlatformServiceOptions {
  appId: string;
  /**
   * The subject these services act for. Required, because the storage capability is durable: a key
   * scoped only by application is shared by every user of the browser and survives sign-out.
   */
  subjectId: string;
  /** Tenant the subject is acting in, when the host is multi-tenant. Scopes storage alongside the subject. */
  tenantId?: string;
  authorize: Authorize; fetcher: typeof fetch; httpOrigins: string[]; storageNamespaces: string[]; config: Record<string, unknown>; flags: Record<string, boolean>; messages: Record<string, string>; dialog?: (message: string) => Promise<boolean>; notify?: (message: string) => void; auditRejected?: (capability: string, resource: string, reason: string) => void; /** Durable backing for the storage capability. Defaults to memory, which is cleared on reload. */ storage?: PersistentKeyValueStore }
export function createPlatformServices(options: PlatformServiceOptions) {
  const backing = options.storage ?? new MemoryKeyValueStore();
  const checkNamespace = (namespace: string) => { if (!options.storageNamespaces.includes(namespace)) { options.auditRejected?.("storage", namespace, "namespace"); throw new Error(`Storage namespace is not allowed: ${namespace}`); } };
  // Keys are scoped by tenant, subject, app and namespace. Dropping the subject would let a durable
  // store hand one user's data to the next person to sign in on the same browser.
  const scope = `${encodeURIComponent(options.tenantId ?? "-")}:${encodeURIComponent(options.subjectId)}:${encodeURIComponent(options.appId)}`;
  const prefix = `camille:${scope}:`;
  const storageKey = (namespace: string, key: string) => `${prefix}${encodeURIComponent(namespace)}:${encodeURIComponent(key)}`;
  return {
    http: { request: async (input: string, init: RequestInit = {}) => { const url = new URL(input); if (!options.httpOrigins.includes(url.origin)) { options.auditRejected?.("http", url.origin, "origin"); throw new Error(`HTTP origin is not allowed: ${url.origin}`); } const method = (init.method ?? "GET").toUpperCase(); await options.authorize({ appId: options.appId, capability: "http", action: method, resource: url.origin }); return options.fetcher.call(globalThis, input, init); } },
    storage: {
      get: (namespace: string, key: string) => { checkNamespace(namespace); const raw = backing.getItem(storageKey(namespace, key)); if (raw === null) return undefined; try { return JSON.parse(raw) as unknown; } catch { backing.removeItem(storageKey(namespace, key)); return undefined; } },
      set: (namespace: string, key: string, value: unknown) => { checkNamespace(namespace); try { backing.setItem(storageKey(namespace, key), JSON.stringify(value)); } catch (error) { options.auditRejected?.("storage", namespace, "write-failed"); throw error instanceof Error ? error : new Error(String(error)); } },
      remove: (namespace: string, key: string) => { checkNamespace(namespace); backing.removeItem(storageKey(namespace, key)); },
      /** Drops every value this subject stored for this app. Hosts should call it on sign-out. */
      clear: () => { for (const key of backing.keys?.() ?? []) if (key.startsWith(prefix)) backing.removeItem(key); }
    },
    config: { get: (key: string) => structuredClone(options.config[key]) }, featureFlags: { enabled: (key: string) => options.flags[key] === true }, i18n: { translate: (key: string) => options.messages[key] ?? key },
    dialog: { confirm: async (message: string) => options.dialog ? options.dialog(message) : false }, notification: { show: (message: string) => options.notify?.(message) }
  };
}
export type PlatformServices = ReturnType<typeof createPlatformServices>;
