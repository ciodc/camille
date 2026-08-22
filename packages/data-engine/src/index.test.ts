import { describe, expect, it, vi } from "vitest";
import { DataSourceRegistry } from "./index.js";

describe("DataSourceRegistry", () => {
  it("executes a symbolic data source with host context", async () => {
    const sources = new DataSourceRegistry<{ tenantId: string }>();
    sources.register("user.list", async (params, context) => [{ id: params.id, tenant: context.tenantId }]);
    await expect(sources.execute("user.list", { id: 7 }, { tenantId: "acme" })).resolves.toEqual([{ id: 7, tenant: "acme" }]);
  });

  it("rejects unknown and duplicate sources", () => {
    const sources = new DataSourceRegistry();
    sources.register("user.list", async () => []);
    expect(() => sources.register("user.list", async () => [])).toThrow("already registered");
    expect(() => sources.execute("missing", {}, undefined)).toThrow('Unknown data source "missing"');
  });
});

describe("host registry emission", () => {
  it("reports the registered data-source names", () => {
    const registry = new DataSourceRegistry()
      .register("user.list", async () => [])
      .register("operations.summary", async () => ({}));
    expect(registry.names()).toEqual(["user.list", "operations.summary"]);
  });
});

describe("data source contracts", () => {
  const registry = () => new DataSourceRegistry()
    .register("user.list", {
      handler: async (params) => (params.broken ? { rows: "not-an-array" } : { rows: [{ id: "ORD-1" }] }),
      validateParams: (params) => (typeof (params as { page?: unknown }).page === "number" || (params as { page?: unknown }).page === undefined ? true : ['"page" must be a number']),
      validateResult: (value) => (Array.isArray((value as { rows?: unknown }).rows) ? true : ['"rows" must be an array']),
      userScoped: true,
      maxAgeMs: 30_000
    });

  it("executes a source whose params and result satisfy the contract", async () => {
    await expect(registry().execute("user.list", { page: 1 }, undefined)).resolves.toMatchObject({ rows: [{ id: "ORD-1" }] });
  });

  it("names the source when a backend returns the wrong shape", async () => {
    await expect(registry().execute("user.list", { broken: true }, undefined))
      .rejects.toThrow('Data source "user.list" result failed its contract');
  });

  it("rejects params that violate the contract before calling the handler", () => {
    const handler = vi.fn(async () => ({ rows: [] }));
    const strict = new DataSourceRegistry().register("users", { handler, validateParams: () => ['"page" is required'] });
    // Synchronous, like an unknown source: both are caller errors, not runtime conditions.
    expect(() => strict.execute("users", {}, undefined)).toThrow("params failed its contract");
    expect(handler).not.toHaveBeenCalled();
  });

  it("exposes caching metadata so a host does not cache a user-scoped result across identities", () => {
    expect(registry().describe("user.list")).toMatchObject({ userScoped: true, maxAgeMs: 30_000 });
  });

  it("still accepts a bare handler", async () => {
    const plain = new DataSourceRegistry().register("plain", async () => 42);
    await expect(plain.execute("plain", {}, undefined)).resolves.toBe(42);
  });
});
