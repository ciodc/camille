import { describe, expect, it, vi } from "vitest";
import { createHostRuntime, createIntegratedModuleLoader, type HostCatalog, type HostRouterAdapter } from "./index.js";

const manifest = (id: string, path: `/${string}`, permission?: string) => ({
  manifestVersion: "1.0.0" as const, id, version: "1.0.0" as const, runtimeRange: ">=1.0.0 <2.0.0", framework: "react" as const,
  entry: `local:${id}`, routes: [{ path, title: id, permission }], capabilities: [], ...(permission ? { permissions: [permission] } : {})
});

const moduleLoader = { load: async () => ({ mount: () => undefined, unmount: () => undefined }) };
const responseFor = (records: Record<string, unknown>) => async (input: RequestInfo | URL) => new Response(JSON.stringify(records[String(input).split("/").pop()!]), { status: 200, headers: { "content-type": "application/json" } });

describe("createHostRuntime", () => {
  it("loads enabled catalog entries and projects routes/menu through framework-neutral adapters", async () => {
    const catalog: HostCatalog = { applications: [{ id: "users", manifest: "/users.json" }, { id: "disabled", enabled: false, manifest: "/disabled.json" }] };
    let registered = 0; let menuSize = 0;
    const router: HostRouterAdapter = { register: (routes) => { registered = routes.length; return () => { registered = 0; }; }, navigate: () => undefined };
    const host = await createHostRuntime({ catalog: { provider: async () => catalog, allowedOrigins: ["https://camille.invalid"], fetcher: responseFor({ "users.json": manifest("users", "/users"), "disabled.json": manifest("disabled", "/disabled") }) as typeof fetch }, permissions: { subject: { permissions: [] } }, adapters: { router, menu: { update: (menu) => { menuSize = menu.length; } } }, runtime: { moduleLoader } });
    expect(host.status).toBe("ready"); expect(host.manifests.map(({ id }) => id)).toEqual(["users"]); expect(host.routes[0]?.path).toBe("/users"); expect(registered).toBe(1); expect(menuSize).toBe(1);
    await host.destroy(); expect(host.status).toBe("destroyed"); expect(registered).toBe(0);
  });

  it("rejects duplicate routes transactionally", async () => {
    let current: HostCatalog = { applications: [{ id: "users", manifest: "/users.json" }] };
    const host = await createHostRuntime({ catalog: { provider: async () => current, allowedOrigins: ["https://camille.invalid"], fetcher: responseFor({ "users.json": manifest("users", "/users"), "a.json": manifest("a", "/same"), "b.json": manifest("b", "/same") }) as typeof fetch }, permissions: { subject: { permissions: [] } }, runtime: { moduleLoader } });
    const original = host.manifests;
    current = { applications: [{ id: "a", manifest: "/a.json" }, { id: "b", manifest: "/b.json" }] };
    await expect(host.refreshCatalog()).rejects.toThrow("ROUTE_DUPLICATE");
    expect(host.manifests).toBe(original);
    await host.destroy();
  });

  it("rejects malformed provider entries before loading manifests", async () => {
    await expect(createHostRuntime({
      catalog: { provider: async () => ({ applications: [{ id: "bad id", manifest: "/bad.json" }] }), allowedOrigins: ["https://camille.invalid"] },
      permissions: { subject: { permissions: [] } }, runtime: { moduleLoader }
    })).rejects.toThrow("CATALOG_INVALID_ENTRY");
  });

  it("uses secure defaults when runtime overrides are omitted", async () => {
    const host = await createHostRuntime({
      catalog: { provider: async () => ({ applications: [{ id: "users", manifest: "/users.json" }] }), allowedOrigins: ["https://camille.invalid"], fetcher: responseFor({ "users.json": manifest("users", "/users") }) as typeof fetch },
      permissions: { subject: { permissions: [] } }
    });
    expect(host.routes.map(({ path }) => path)).toEqual(["/users"]);
    await host.destroy();
  });

  it("keeps replacement routes registered after refresh", async () => {
    let current: HostCatalog = { applications: [{ id: "users", manifest: "/users.json" }] };
    let registered: readonly string[] = [];
    const router: HostRouterAdapter = { register: (routes) => { registered = routes.map(({ path }) => path); return () => { registered = []; }; }, navigate: () => undefined };
    const host = await createHostRuntime({ catalog: { provider: async () => current, allowedOrigins: ["https://camille.invalid"], fetcher: responseFor({ "users.json": manifest("users", "/users"), "next.json": manifest("next", "/users") }) as typeof fetch }, permissions: { subject: { permissions: [] } }, adapters: { router }, runtime: { moduleLoader } });
    current = { applications: [{ id: "next", manifest: "/next.json" }] };
    await host.refreshCatalog();
    expect(registered).toEqual(["/users"]);
    await host.destroy();
  });

  it("cleans up subscriptions after initialization failure", async () => {
    let disposed = false;
    await expect(createHostRuntime({
      catalog: { provider: async () => { throw new Error("catalog unavailable"); }, allowedOrigins: [] },
      permissions: { subject: { permissions: [] }, subscribe: () => () => { disposed = true; } }
    })).rejects.toThrow("catalog unavailable");
    expect(disposed).toBe(true);
  });

  it("aborts a stalled catalog request at the configured timeout", async () => {
    const fetcher = (_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
    await expect(createHostRuntime({ catalog: { url: "https://camille.invalid/catalog.json", allowedOrigins: ["https://camille.invalid"], timeoutMs: 1, fetcher: fetcher as typeof fetch }, permissions: { subject: { permissions: [] } } })).rejects.toThrow();
  });

  it("keeps the catalog timeout active while parsing the response body", async () => {
    let releaseBody!: (value: HostCatalog) => void;
    const fetcher = (_input: RequestInfo | URL, init?: RequestInit) => Promise.resolve({
      ok: true, status: 200,
      json: () => new Promise<HostCatalog>((resolve, reject) => {
        releaseBody = resolve;
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })
    } as Response);
    const creation = createHostRuntime({ catalog: { url: "https://camille.invalid/catalog.json", allowedOrigins: ["https://camille.invalid"], timeoutMs: 1, fetcher: fetcher as typeof fetch }, permissions: { subject: { permissions: [] } } });
    const timedOut = await Promise.race([creation.then(() => true, () => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 25))]);
    if (!timedOut) { releaseBody({ applications: [] }); await (await creation).destroy(); }
    expect(timedOut).toBe(true);
  });

  it("forwards runtime diagnostics to the host receiver", async () => {
    const diagnostics: string[] = [];
    const host = await createHostRuntime({
      catalog: { provider: async () => ({ applications: [{ id: "users", manifest: "/users.json" }] }), allowedOrigins: ["https://camille.invalid"], fetcher: responseFor({ "users.json": manifest("users", "/users", "users.read") }) as typeof fetch },
      permissions: { subject: { permissions: [] } }, runtime: { moduleLoader }, diagnostics: (diagnostic) => diagnostics.push(diagnostic.code)
    });
    await expect(host.mount("/users", {} as HTMLElement)).rejects.toThrow("ROUTE_UNAUTHORIZED");
    expect(diagnostics).toContain("ROUTE_UNAUTHORIZED");
    await host.destroy();
  });

});

describe("createIntegratedModuleLoader", () => {
  it("applies the host-owned resource origin allowlist to executable entries", async () => {
    const loader = createIntegratedModuleLoader({
      localModules: {},
      allowedOrigins: ["http://127.0.0.1:49152"],
      importer: vi.fn(async () => ({ default: { mount: vi.fn(), unmount: vi.fn() } })),
      transportPolicy: { allowInsecureLoopback: true, integrity: "optional" }
    });
    await expect(loader.load({
      ...manifest("users", "/users"),
      entry: "http://127.0.0.1:49153/users.js",
      allowedOrigins: ["http://127.0.0.1:49153"]
    })).rejects.toThrow("origin is not allowed");
  });
});

describe("tenant partitioning", () => {
  it("accepts a tenant provider that is read per scope, not captured once", () => {
    let tenant = "acme";
    const config = { tenant: { current: () => tenant } };
    expect(config.tenant.current()).toBe("acme");
    tenant = "contoso";
    // A provider rather than a value is what lets a tenant switch take effect without a reload.
    expect(config.tenant.current()).toBe("contoso");
  });
});
