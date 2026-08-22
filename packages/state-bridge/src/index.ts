type Listener = () => void;

export interface StateScope {
  read<T = unknown>(namespace: string, key: string): T | undefined;
  write(namespace: string, key: string, value: unknown): void;
  subscribe(namespace: string, listener: Listener): () => void;
  revoke(): void;
}

export interface NamespacedStateStoreOptions {
  /** Reports a subscriber that threw. Notification of the remaining subscribers continues regardless. */
  onListenerError?: (context: { namespace: string; ownerId: string; error: unknown }) => void;
  /**
   * Maximum nesting of writes triggered from inside a subscriber. Two applications that write in
   * response to each other form a cycle; unbounded that is a stack overflow, which takes the page
   * rather than the applications responsible.
   */
  maxWriteDepth?: number;
}

export class StateCycleError extends Error {
  constructor(readonly namespace: string, readonly depth: number) {
    super(`State write depth ${depth} exceeded in namespace "${namespace}". Two subscribers are likely writing in a cycle.`);
    this.name = "StateCycleError";
  }
}

/**
 * Stores an owned, deeply frozen copy.
 *
 * Handing back the caller's own object would make read access indistinguishable from write access:
 * a scope granted read-only could mutate the stored value in place and every other application
 * would see it. Cloning at write costs once; freezing means readers cannot mutate what they share.
 */
function ownedCopy(value: unknown, context: string): unknown {
  const copy = structuredClone(value);
  const seal = (node: unknown, path: string): unknown => {
    if (node === null || typeof node !== "object") return node;
    // structuredClone preserves Map, Set, Date and friends, and Object.freeze does not stop
    // map.set(), set.add() or date.setTime(). One shared copy would still let the first reader
    // change what later readers observe, so these boundaries carry JSON values only.
    const tag = Object.prototype.toString.call(node).slice(8, -1);
    if (tag !== "Object" && tag !== "Array") {
      throw new TypeError(`${context} must be a JSON value; found ${tag} at ${path || "the root"}. Serialize it first — freezing cannot make a ${tag} immutable.`);
    }
    if (Object.isFrozen(node)) return node;
    Object.freeze(node);
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) seal(child, path ? `${path}.${key}` : key);
    return node;
  };
  return seal(copy, "");
}

/** Separator that cannot appear in an application id or namespace, so keys cannot collide. */
const SEPARATOR = "\u0000";

export class NamespacedStateStore {
  private readonly data = new Map<string, Map<string, unknown>>();
  private readonly listeners = new Map<string, Map<string, Set<Listener>>>();
  private depth = 0;

  constructor(private readonly options: NamespacedStateStoreOptions = {}) {}

  /** Notifies every subscriber, isolating each one so a throwing listener cannot stop the rest. */
  private notify(key: string, namespace: string): void {
    const limit = this.options.maxWriteDepth ?? 8;
    if (this.depth >= limit) throw new StateCycleError(namespace, this.depth);
    this.depth += 1;
    try {
      for (const [ownerId, owned] of this.listeners.get(key) ?? []) {
        for (const listener of [...owned]) {
          try { listener(); }
          catch (error) {
            if (error instanceof StateCycleError) throw error;
            this.options.onListenerError?.({ namespace, ownerId: ownerId.split(SEPARATOR).at(-1) ?? ownerId, error });
          }
        }
      }
    } finally { this.depth -= 1; }
  }

  /**
   * @param partition Isolates one tenant's state from another's. Two scopes in different partitions
   * never read each other's values, even in the same namespace. Omitting it keeps every scope in one
   * shared partition, which is correct only for a single-tenant host.
   */
  createScope(appId: string, readNamespaces: Iterable<string>, writeNamespaces: Iterable<string>, partition?: string): StateScope {
    const nsKey = (namespace: string) => `${partition ?? ""}${SEPARATOR}${namespace}`;
    const ownerKey = `${partition ?? ""}${SEPARATOR}${appId}`;
    const reads = new Set(readNamespaces); const writes = new Set(writeNamespaces); let revoked = false;
    const active = () => { if (revoked) throw new Error(`State scope for "${appId}" is revoked`); };
    const allowed = (set: Set<string>, action: string, namespace: string) => { if (!set.has(namespace)) throw new Error(`App "${appId}" is not allowed to ${action} namespace "${namespace}"`); };
    return {
      read: <T>(namespace: string, key: string) => { active(); allowed(reads, "read", namespace); return this.data.get(nsKey(namespace))?.get(key) as T | undefined; },
      write: (namespace, key, value) => {
        active(); allowed(writes, "write", namespace);
        const scoped = nsKey(namespace);
        const values = this.data.get(scoped) ?? new Map();
        this.data.set(scoped, values);
        values.set(key, ownedCopy(value, `State value "${namespace}/${key}"`));
        this.notify(scoped, namespace);
      },
      subscribe: (namespace, listener) => { active(); allowed(reads, "subscribe to", namespace); const scoped = nsKey(namespace); const owners = this.listeners.get(scoped) ?? new Map(); this.listeners.set(scoped, owners); const owned = owners.get(ownerKey) ?? new Set(); owners.set(ownerKey, owned); owned.add(listener); return () => owned.delete(listener); },
      revoke: () => { if (!revoked) { revoked = true; for (const owners of this.listeners.values()) owners.delete(ownerKey); } }
    };
  }

  listenerCount(namespace: string, partition?: string): number { let count = 0; for (const listeners of this.listeners.get(`${partition ?? ""}${SEPARATOR}${namespace}`)?.values() ?? []) count += listeners.size; return count; }
}
