type Listener = (payload: unknown) => void;

export interface TopicEventBusOptions {
  /** Reports a subscriber that threw. Delivery to the remaining subscribers continues regardless. */
  onListenerError?: (context: { topic: string; ownerId: string; error: unknown }) => void;
  /**
   * Maximum nesting of publishes triggered from inside a subscriber. Two applications that respond
   * to each other's events form a cycle; without a bound that is a stack overflow, which takes the
   * whole page rather than the applications that caused it.
   */
  maxPublishDepth?: number;
}

export class EventCycleError extends Error {
  constructor(readonly topic: string, readonly depth: number) {
    super(`Event publish depth ${depth} exceeded while publishing "${topic}". Two subscribers are likely republishing in a cycle.`);
    this.name = "EventCycleError";
  }
}
export interface EventScope { publish(topic: string, payload: unknown): void; subscribe(topic: string, listener: Listener): () => void; revoke(): void }

/**
 * Delivers an owned, deeply frozen copy.
 *
 * Broadcasting the publisher's own object lets the first subscriber rewrite what every later
 * subscriber receives, and mutate the publisher's object in the process — cross-application
 * influence through a channel that is supposed to be one-way.
 *
 * Kept local rather than shared: this package and `@camille/state-bridge` are dependency-free
 * leaves, and the same guarantee is asserted by tests in both.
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

/** Separator that cannot appear in an application id or topic, so keys cannot be forged by collision. */
const SEPARATOR = "\u0000";
export class TopicEventBus {
  private readonly listeners = new Map<string, Map<string, Set<Listener>>>();
  private depth = 0;
  constructor(
    private readonly validators: Readonly<Record<string, (payload: unknown) => boolean>> = {},
    private readonly options: TopicEventBusOptions = {}
  ) {}

  /**
   * Delivers to every subscriber, isolating each one.
   *
   * A platform whose premise is failure isolation cannot let one application's throwing listener
   * stop delivery to the others, or surface as an error in the publisher.
   */
  private deliver(key: string, payload: unknown, topic: string): void {
    const limit = this.options.maxPublishDepth ?? 8;
    if (this.depth >= limit) throw new EventCycleError(topic, this.depth);
    this.depth += 1;
    try {
      for (const [ownerId, ownerListeners] of this.listeners.get(key) ?? []) {
        for (const listener of [...ownerListeners]) {
          try { listener(payload); }
          catch (error) {
            if (error instanceof EventCycleError) throw error;
            this.options.onListenerError?.({ topic, ownerId: ownerId.split(SEPARATOR).at(-1) ?? ownerId, error });
          }
        }
      }
    } finally { this.depth -= 1; }
  }
  /**
   * @param partition Isolates one tenant's traffic from another's. Two scopes in different
   * partitions never see each other's events, even on the same topic. Omitting it keeps every
   * scope in one shared partition, which is correct only for a single-tenant host.
   */
  createScope(appId: string, publishTopics: Iterable<string>, subscribeTopics: Iterable<string>, partition?: string): EventScope {
    const topicKey = (topic: string) => `${partition ?? ""}${SEPARATOR}${topic}`;
    const ownerKey = `${partition ?? ""}${SEPARATOR}${appId}`;
    const publish = new Set(publishTopics); const subscribe = new Set(subscribeTopics); let revoked = false;
    const assertActive = () => { if (revoked) throw new Error(`Event scope for "${appId}" is revoked`); };
    const removeOwned = () => { for (const owners of this.listeners.values()) owners.delete(ownerKey); };
    return {
      publish: (topic, payload) => { assertActive(); if (!publish.has(topic)) throw new Error(`App "${appId}" is not allowed to publish "${topic}"`); if (this.validators[topic] && !this.validators[topic](payload)) throw new Error(`Invalid payload for event topic "${topic}"`); this.deliver(topicKey(topic), ownedCopy(payload, `Payload for "${topic}"`), topic); },
      subscribe: (topic, listener) => { assertActive(); if (!subscribe.has(topic)) throw new Error(`App "${appId}" is not allowed to subscribe to "${topic}"`); const key = topicKey(topic); const owners = this.listeners.get(key) ?? new Map(); this.listeners.set(key, owners); const owned = owners.get(ownerKey) ?? new Set(); owners.set(ownerKey, owned); owned.add(listener); return () => owned.delete(listener); },
      revoke: () => { if (!revoked) { revoked = true; removeOwned(); } }
    };
  }
  listenerCount(topic: string, partition?: string): number { let count = 0; for (const listeners of this.listeners.get(`${partition ?? ""}${SEPARATOR}${topic}`)?.values() ?? []) count += listeners.size; return count; }
}
