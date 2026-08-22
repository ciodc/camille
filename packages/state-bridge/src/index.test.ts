import { describe, expect, it, vi } from "vitest";
import { NamespacedStateStore } from "./index.js";
describe("NamespacedStateStore", () => {
  it("isolates reads and writes by grants", () => { const store = new NamespacedStateStore(); const writer = store.createScope("a", ["shared"], ["shared"]); writer.write("shared", "count", 1); expect(writer.read("shared", "count")).toBe(1); expect(() => writer.write("private", "x", 1)).toThrow("not allowed to write"); });
  it("notifies observers and revokes subscriptions", () => { const store = new NamespacedStateStore(); const scope = store.createScope("a", ["shared"], ["shared"]); const listener = vi.fn(); scope.subscribe("shared", listener); scope.write("shared", "x", 1); expect(listener).toHaveBeenCalledOnce(); scope.revoke(); expect(() => scope.read("shared", "x")).toThrow("revoked"); expect(store.listenerCount("shared")).toBe(0); });
});

describe("read-only means read-only", () => {
  it("prevents a read-only scope from mutating a stored object in place", () => {
    const store = new NamespacedStateStore();
    const writer = store.createScope("writer", ["shared"], ["shared"]);
    const reader = store.createScope("reader", ["shared"], []);
    writer.write("shared", "cart", { items: ["book"] });

    expect(() => reader.write("shared", "cart", { items: ["hacked"] })).toThrow("not allowed to write");
    const value = reader.read<{ items: string[] }>("shared", "cart")!;
    // Without an owned, frozen copy, read access would be indistinguishable from write access.
    expect(() => value.items.push("smuggled")).toThrow();
    expect(writer.read("shared", "cart")).toEqual({ items: ["book"] });
  });

  it("does not let the writer mutate the stored value after writing it", () => {
    const store = new NamespacedStateStore();
    const writer = store.createScope("writer", ["shared"], ["shared"]);
    const original = { items: ["book"] };
    writer.write("shared", "cart", original);
    original.items.push("added-after-write");
    expect(writer.read("shared", "cart")).toEqual({ items: ["book"] });
  });
});

describe("failure isolation between subscribers", () => {
  it("notifies every subscriber even when one throws", () => {
    const errors: Array<{ ownerId: string }> = [];
    const store = new NamespacedStateStore({ onListenerError: (context) => errors.push(context) });
    const writer = store.createScope("w", ["ns"], ["ns"]);
    const broken = store.createScope("b", ["ns"], []);
    const healthy = store.createScope("c", ["ns"], []);
    const seen: string[] = [];
    broken.subscribe("ns", () => { throw new Error("listener b exploded"); });
    healthy.subscribe("ns", () => seen.push("c"));

    expect(() => writer.write("ns", "k", 1)).not.toThrow();
    expect(seen).toEqual(["c"]);
    expect(errors).toEqual([expect.objectContaining({ ownerId: "b", namespace: "ns" })]);
  });

  it("bounds a write cycle instead of overflowing the stack", () => {
    const store = new NamespacedStateStore({ maxWriteDepth: 4 });
    const a = store.createScope("a", ["ns"], ["ns"]);
    const b = store.createScope("b", ["ns"], ["ns"]);
    let writes = 0;
    a.subscribe("ns", () => { writes += 1; a.write("ns", "x", writes); });
    expect(() => b.write("ns", "x", 0)).toThrow(/write depth/);
  });
});

describe("tenant partitions", () => {
  it("keeps one tenant's state invisible to another", () => {
    const store = new NamespacedStateStore();
    const acme = store.createScope("users", ["cart"], ["cart"], "acme");
    const contoso = store.createScope("users", ["cart"], ["cart"], "contoso");
    acme.write("cart", "items", ["acme-only"]);
    expect(acme.read("cart", "items")).toEqual(["acme-only"]);
    expect(contoso.read("cart", "items")).toBeUndefined();
  });

  it("does not notify across partitions", () => {
    const store = new NamespacedStateStore();
    const acme = store.createScope("users", ["cart"], ["cart"], "acme");
    const contoso = store.createScope("users", ["cart"], ["cart"], "contoso");
    const seen: string[] = [];
    contoso.subscribe("cart", () => seen.push("contoso"));
    acme.subscribe("cart", () => seen.push("acme"));
    acme.write("cart", "items", [1]);
    expect(seen).toEqual(["acme"]);
  });
});

describe("structured containers", () => {
  it("refuses values freezing cannot protect", () => {
    const store = new NamespacedStateStore();
    const scope = store.createScope("w", ["ns"], ["ns"]);
    expect(() => scope.write("ns", "index", new Map([["a", 1]]))).toThrow(/JSON value; found Map/);
    expect(() => scope.write("ns", "seen", new Set([1]))).toThrow(/found Set/);
    expect(() => scope.write("ns", "cart", { updatedAt: new Date(0) })).toThrow(/found Date/);
  });

  it("names the namespace and key that failed", () => {
    const store = new NamespacedStateStore();
    const scope = store.createScope("w", ["users"], ["users"]);
    expect(() => scope.write("users", "cart", new Map())).toThrow(/State value "users\/cart"/);
  });
});
