import { describe, expect, it, vi } from "vitest";
import { TopicEventBus } from "./index.js";
describe("TopicEventBus", () => {
  it("delivers only allowlisted topics", () => { const bus = new TopicEventBus(); const a = bus.createScope("a", ["user.changed"], []); const b = bus.createScope("b", [], ["user.changed"]); const listener = vi.fn(); b.subscribe("user.changed", listener); a.publish("user.changed", { id: 1 }); expect(listener).toHaveBeenCalledWith({ id: 1 }); expect(() => a.publish("admin.changed", {})).toThrow("not allowed to publish"); });
  it("removes owned subscriptions and rejects calls after revoke", () => { const bus = new TopicEventBus(); const scope = bus.createScope("a", ["x"], ["x"]); const listener = vi.fn(); scope.subscribe("x", listener); scope.revoke(); expect(() => scope.publish("x", 1)).toThrow("revoked"); expect(bus.listenerCount("x")).toBe(0); });
  it("rejects payloads that violate the topic schema", () => { const bus = new TopicEventBus({ "user.changed": (payload) => typeof payload === "object" && payload !== null && "id" in payload }); const scope = bus.createScope("a", ["user.changed"], []); expect(() => scope.publish("user.changed", {})).toThrow("payload"); expect(() => scope.publish("user.changed", { id: "1" })).not.toThrow(); });
});

describe("failure isolation between subscribers", () => {
  it("delivers to every subscriber even when one throws", () => {
    const errors: Array<{ ownerId: string }> = [];
    const bus = new TopicEventBus({}, { onListenerError: (context) => errors.push(context) });
    const publisher = bus.createScope("a", ["t"], []);
    const broken = bus.createScope("b", [], ["t"]);
    const healthy = bus.createScope("c", [], ["t"]);
    const seen: string[] = [];
    broken.subscribe("t", () => { throw new Error("subscriber b exploded"); });
    healthy.subscribe("t", () => seen.push("c"));

    // A platform premised on failure isolation cannot let one app's listener break another's.
    expect(() => publisher.publish("t", {})).not.toThrow();
    expect(seen).toEqual(["c"]);
    expect(errors).toEqual([expect.objectContaining({ ownerId: "b", topic: "t" })]);
  });

  it("bounds a publish cycle instead of overflowing the stack", () => {
    const bus = new TopicEventBus({}, { maxPublishDepth: 4 });
    const a = bus.createScope("a", ["x"], ["y"]);
    const b = bus.createScope("b", ["y"], ["x"]);
    a.subscribe("y", () => a.publish("x", {}));
    b.subscribe("x", () => b.publish("y", {}));
    expect(() => a.publish("x", {})).toThrow(/publish depth/);
  });

  it("still reports a rejected payload to the publisher", () => {
    const bus = new TopicEventBus({ t: (payload) => typeof payload === "string" });
    const publisher = bus.createScope("a", ["t"], []);
    // Validation is the publisher's own contract, not a subscriber failure.
    expect(() => publisher.publish("t", 42)).toThrow("Invalid payload");
  });
});

describe("tenant partitions", () => {
  it("does not deliver one tenant's events to another", () => {
    const bus = new TopicEventBus();
    const acme = bus.createScope("users", ["user.selected"], ["user.selected"], "acme");
    const contoso = bus.createScope("users", ["user.selected"], ["user.selected"], "contoso");
    const seen: string[] = [];
    contoso.subscribe("user.selected", () => seen.push("contoso"));
    acme.subscribe("user.selected", () => seen.push("acme"));
    acme.publish("user.selected", { userId: "ORD-1" });
    expect(seen).toEqual(["acme"]);
  });

  it("revokes only the scope in its own partition", () => {
    const bus = new TopicEventBus();
    const acme = bus.createScope("users", [], ["t"], "acme");
    const contoso = bus.createScope("users", ["t"], ["t"], "contoso");
    acme.subscribe("t", () => undefined);
    contoso.subscribe("t", () => undefined);
    acme.revoke();
    expect(bus.listenerCount("t", "acme")).toBe(0);
    expect(bus.listenerCount("t", "contoso")).toBe(1);
  });
});

describe("payloads are owned", () => {
  it("stops a subscriber rewriting what later subscribers receive", () => {
    const bus = new TopicEventBus();
    const publisher = bus.createScope("pub", ["user.selected"], []);
    const first = bus.createScope("a", [], ["user.selected"]);
    const second = bus.createScope("b", [], ["user.selected"]);
    let seen: string | undefined;
    first.subscribe("user.selected", (payload) => {
      // A one-way broadcast must not become a channel for influencing other subscribers.
      expect(() => { (payload as { userId: string }).userId = "TAMPERED"; }).toThrow();
    });
    second.subscribe("user.selected", (payload) => { seen = (payload as { userId: string }).userId; });
    const sent = { userId: "ORD-1042" };
    publisher.publish("user.selected", sent);
    expect(seen).toBe("ORD-1042");
    expect(sent.userId).toBe("ORD-1042");
  });
});

describe("structured containers", () => {
  const bus = () => {
    const b = new TopicEventBus();
    return { publisher: b.createScope("pub", ["t"], []), bus: b };
  };

  it("refuses a Map, which freezing cannot make immutable", () => {
    const { publisher } = bus();
    expect(() => publisher.publish("t", { rows: new Map([["a", 1]]) })).toThrow(/JSON value; found Map/);
  });

  it("refuses a Set and a Date for the same reason", () => {
    const { publisher } = bus();
    expect(() => publisher.publish("t", { tags: new Set([1]) })).toThrow(/found Set/);
    expect(() => publisher.publish("t", { at: new Date(0) })).toThrow(/found Date/);
  });

  it("names the path so the offending field is obvious", () => {
    const { publisher } = bus();
    expect(() => publisher.publish("t", { user: { placed: new Date(0) } })).toThrow(/at user\.placed/);
  });

  it("still accepts nested JSON values", () => {
    const { publisher } = bus();
    expect(() => publisher.publish("t", { user: { id: "ORD-1", lines: [{ sku: "A", qty: 2 }] } })).not.toThrow();
  });
});
