import { afterEach, describe, expect, it, vi } from "vitest";
import { MicroAppRouter } from "./index.js";

const schema = {
  schemaVersion: "1.0.0",
  id: "user-center",
  version: "1.0.0",
  routes: [{ path: "/users", root: { type: "stack" } }]
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });

describe("MicroAppRouter", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("invokes the browser fetch API with its global receiver", async () => {
    vi.stubGlobal("fetch", function (this: unknown) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      return Promise.resolve(json(schema));
    });
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/users", schemaUrl: "/users/schema.json" }]);
    await expect(router.load("/users/users")).resolves.toMatchObject({ appId: "user-center" });
  });

  it("resolves a shell URL to a remote schema and internal route", async () => {
    const fetcher = vi.fn(async () => json(schema, { status: 200 }));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/microapps/user-center/schema.json" }], fetcher);
    const result = await router.load("/microapps/user-center/users");
    expect(fetcher).toHaveBeenCalledWith("/microapps/user-center/schema.json", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(result).toMatchObject({ appId: "user-center", routePath: "/users", schema });
  });

  it("crosses the schema boundary without credentials and without following redirects", async () => {
    const fetcher = vi.fn(async () => json(schema));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/users", schemaUrl: "/schema.json" }], fetcher);
    await router.load("/users/users");
    expect(fetcher).toHaveBeenCalledWith("/schema.json", expect.objectContaining({
      credentials: "omit",
      redirect: "error",
      headers: { accept: "application/json" }
    }));
  });

  it("loads and validates an optional remote side-menu contract", async () => {
    const menu = { version: "1.0.0", appId: "user-center", items: [{ path: "/microapps/user-center/users", name: "Users", icon: "table" }] };
    const fetcher = vi.fn(async (url: string) => json(url.endsWith("menu.json") ? menu : schema));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/schema.json", menuUrl: "/menu.json" }], fetcher);
    await expect(router.load("/microapps/user-center/users")).resolves.toMatchObject({ menu });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("rejects menu links outside the registered MicroApp mount", async () => {
    const menu = { version: "1.0.0", appId: "user-center", items: [{ path: "/admin", name: "Admin" }] };
    const fetcher = vi.fn(async (url: string) => json(url.endsWith("menu.json") ? menu : schema));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/schema.json", menuUrl: "/menu.json" }], fetcher);
    await expect(router.load("/microapps/user-center/users")).rejects.toThrow('Menu path "/admin" must stay within mount path');
  });

  it("accepts registered standalone demo links over http or https", async () => {
    const menu = { version: "1.0.0", appId: "user-center", items: [{ href: "http://localhost:4173/microapps/user-center/users", name: "React project" }, { href: "https://vue.example/users", name: "Vue project" }] };
    const fetcher = vi.fn(async (url: string) => json(url.endsWith("menu.json") ? menu : schema));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/schema.json", menuUrl: "/menu.json" }], fetcher);
    await expect(router.load("/microapps/user-center/users")).resolves.toMatchObject({ menu });
  });

  it("rejects executable protocols in standalone menu links", async () => {
    const menu = { version: "1.0.0", appId: "user-center", items: [{ href: "javascript:alert(1)", name: "Unsafe" }] };
    const fetcher = vi.fn(async (url: string) => json(url.endsWith("menu.json") ? menu : schema));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/schema.json", menuUrl: "/menu.json" }], fetcher);
    await expect(router.load("/microapps/user-center/users")).rejects.toThrow("Menu href must use http or https");
  });

  it("rejects unknown shell routes before fetching", async () => {
    const fetcher = vi.fn();
    const router = new MicroAppRouter([], fetcher);
    await expect(router.load("/unknown")).rejects.toThrow('No MicroApp is mounted for "/unknown"');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects invalid remote JSON at the trust boundary", async () => {
    const router = new MicroAppRouter(
      [{ appId: "bad", mountPath: "/bad", schemaUrl: "https://cdn.example/bad.json" }],
      async () => json({ id: "bad" }),
      { allowedOrigins: ["https://cdn.example"] }
    );
    await expect(router.load("/bad/home")).rejects.toThrow("Invalid MicroApp schema");
  });

  it("rejects schema origins the host has not allowlisted", async () => {
    const fetcher = vi.fn();
    const router = new MicroAppRouter([{ appId: "bad", mountPath: "/bad", schemaUrl: "https://evil.example/schema.json" }], fetcher);
    await expect(router.load("/bad/home")).rejects.toThrow("origin is not allowed: https://evil.example");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects allowlisted origins that are not https or loopback", async () => {
    const fetcher = vi.fn();
    const router = new MicroAppRouter(
      [{ appId: "bad", mountPath: "/bad", schemaUrl: "http://cdn.example/schema.json" }],
      fetcher,
      { allowedOrigins: ["http://cdn.example"] }
    );
    await expect(router.load("/bad/home")).rejects.toThrow("transport is not allowed: http://cdn.example");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a schema response that is not declared JSON", async () => {
    const router = new MicroAppRouter(
      [{ appId: "user-center", mountPath: "/users", schemaUrl: "/schema.json" }],
      async () => new Response(JSON.stringify(schema), { headers: { "content-type": "text/html" } })
    );
    await expect(router.load("/users")).rejects.toThrow('unsupported content type "text/html"');
  });

  it("rejects a schema response larger than the configured byte cap", async () => {
    const bulky = { ...schema, routes: [{ path: "/users", root: { type: "stack" }, title: "x".repeat(4096) }] };
    const router = new MicroAppRouter(
      [{ appId: "user-center", mountPath: "/users", schemaUrl: "/schema.json" }],
      async () => json(bulky),
      { maxBytes: 512 }
    );
    await expect(router.load("/users")).rejects.toThrow("exceeds the 512 byte limit");
  });

  it("aborts a schema fetch that exceeds the timeout", async () => {
    const fetcher = vi.fn((_url: string, init: { signal: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    }));
    const router = new MicroAppRouter([{ appId: "user-center", mountPath: "/users", schemaUrl: "/schema.json" }], fetcher, { timeoutMs: 10 });
    await expect(router.load("/users")).rejects.toThrow("load timeout");
  });
});
