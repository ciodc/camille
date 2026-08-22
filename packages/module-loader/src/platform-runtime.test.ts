import { describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import {
  CompatibilityPolicy, CompositionGuard, IframeMicroAppModule, InstanceRegistry, PrefetchScheduler, RolloutResolver,
  RuntimeBudgetMonitor, RuntimeBudgetViolation, RuntimeInspector, RuntimePluginManager,
  SharedDependencyGovernor, createServiceWorkerPolicy, resolveSsrDescriptor
} from "./platform-runtime.js";

const manifest = (overrides: Partial<IntegratedMicroAppManifest> = {}): IntegratedMicroAppManifest => ({
  manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0",
  framework: "react", entry: "https://cdn.example.com/users.js", routes: [{ path: "/users", title: "Users" }], capabilities: [], allowedOrigins: ["https://cdn.example.com"], ...overrides
});

const evaluateServiceWorker = (source: string, environment: Record<string, unknown>) => {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  const self = { addEventListener: (type: string, listener: (event: Record<string, unknown>) => void) => listeners.set(type, listener) };
  Function("self", "caches", "fetch", "URL", source)(self, environment.caches, environment.fetch, URL);
  return listeners;
};

describe("platform runtime governance", () => {
  it("prefetches within network and byte budgets", async () => {
    const fetcher = vi.fn(async () => new Response("asset"));
    const scheduler = new PrefetchScheduler({ fetcher, network: () => ({ effectiveType: "4g" }), idle: (callback) => callback() });
    scheduler.schedule({ strategy: "idle", budget: { maxBytes: 10, maxConcurrent: 1 } }, [{ url: "https://cdn.example.com/a.js", kind: "script", bytes: 5 }, { url: "https://cdn.example.com/b.js", kind: "script", bytes: 20 }]);
    await new Promise((resolve) => setTimeout(resolve, 10)); expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("governs dependency conflicts and plugin rewrites", async () => {
    const governor = new SharedDependencyGovernor();
    const resolutions = governor.resolve({ react: { requiredVersion: "^19", strictVersion: true, fallback: "reject" } }, { react: "18.3.0" });
    expect(resolutions[0]?.outcome).toBe("rejected"); expect(() => governor.assert(resolutions)).toThrow("react");
    expect(governor.resolve({ react: { requiredVersion: "~18.2.0", strictVersion: true, fallback: "reject" } }, { react: "18.0.0" })[0]?.outcome).toBe("rejected");
    expect(governor.resolve({ react: { requiredVersion: ">=18.2.0 <18.3.0", strictVersion: true, fallback: "reject" } }, { react: "18.3.0" })[0]?.outcome).toBe("rejected");
    expect(governor.resolve({ react: { requiredVersion: ">=18.2.0 <18.3.0", strictVersion: true, fallback: "reject" } }, { react: "18.2.5" })[0]?.outcome).toBe("shared");
    const plugins = new RuntimePluginManager([{ name: "secure", beforeResourceLoad: () => ({ url: "javascript:alert(1)", kind: "script" }) }]);
    await expect(plugins.resource({ manifest: manifest(), attributes: {}, resource: { url: "https://cdn.example.com/a.js", kind: "script" } })).rejects.toThrow("HTTPS");
  });

  it("uses full semver ranges for strict shared dependency conflicts", () => {
    const governor = new SharedDependencyGovernor();
    expect(governor.resolve({ react: { requiredVersion: "~18.2.0", strictVersion: true, fallback: "reject" } }, { react: "18.0.0" })[0]).toMatchObject({ outcome: "rejected", reason: "strict version conflict" });
    expect(governor.resolve({ react: { requiredVersion: ">=18.2.0 <18.3.0", strictVersion: true, fallback: "bundle" } }, { react: "18.3.0" })[0]).toMatchObject({ outcome: "bundle", reason: "strict version conflict" });
    expect(governor.resolve({ react: { requiredVersion: ">=18.2.0 <18.3.0", strictVersion: true, fallback: "reject" } }, { react: "18.2.1" })[0]).toMatchObject({ outcome: "shared", hostVersion: "18.2.1" });
  });

  it("implements rollout, composition, compatibility, budgets, instances, and inspection", () => {
    const resolver = new RolloutResolver();
    expect(resolver.resolve({ tenantOverrides: { acme: "2.0.0" } }, { appId: "users", tenantId: "acme", subjectId: "u1", stableVersion: "1.0.0" }).version).toBe("2.0.0");
    expect(() => new CompositionGuard().assert({ id: "parent", composition: { allowChildren: true, allowedChildren: ["child"] } }, "other", 1)).toThrow("allowed child");
    expect(new CompatibilityPolicy().compare({ capabilities: "backward" }, { manifestVersion: "1", capabilities: ["http"], events: [] }, { manifestVersion: "1", capabilities: [], events: [] })).toContain("capability removed: http");
    expect(() => new RuntimeBudgetMonitor().assert({ mountMs: 10 }, { mountMs: 11 })).toThrow(RuntimeBudgetViolation);
    const registry = new InstanceRegistry(); const definition = manifest({ instancePolicy: { multiple: true, maximum: 1 } }); expect(registry.allocate(definition, "one")).toBe("one"); expect(() => registry.allocate(definition, "two")).toThrow("limit");
    const inspector = new RuntimeInspector(); inspector.register(definition, "one"); inspector.update("users", "one", { state: "active" }); expect(inspector.snapshot()[0]?.state).toBe("active");
  });


  it("cleans up a timed out iframe mount so it can be retried", async () => {
    const previousDocument = globalThis.document; const previousWindow = globalThis.window;
    const listeners = new Set<(event: MessageEvent) => void>(); const appended: unknown[] = [];
    try {
      const createIframe = () => ({
        contentWindow: { postMessage: vi.fn() }, name: "", referrerPolicy: "", loading: "", src: "",
        setAttribute: vi.fn(), remove: vi.fn(() => { appended.pop(); })
      });
      vi.stubGlobal("document", { createElement: vi.fn(() => createIframe()) });
      vi.stubGlobal("window", {
        addEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => { if (type === "message") listeners.add(listener); }),
        removeEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => { if (type === "message") listeners.delete(listener); })
      });
      const module = new IframeMicroAppModule({ url: "https://legacy.example.com/app/", readyTimeoutMs: 1 });
      const context = { appId: "users", instanceId: "one", bridge: {}, shadowRoot: undefined, cleanup: { add: vi.fn() }, target: { appendChild: vi.fn((iframe: unknown) => appended.push(iframe)) } };

      await expect(module.mount(context as never)).rejects.toThrow("ready timeout");
      expect(listeners.size).toBe(0); expect(appended).toHaveLength(0);
      await expect(module.mount(context as never)).rejects.toThrow("ready timeout");
      expect(listeners.size).toBe(0); expect(appended).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
      if (previousDocument) vi.stubGlobal("document", previousDocument);
      if (previousWindow) vi.stubGlobal("window", previousWindow);
    }
  });

  it("validates SSR origins and generates versioned offline caching", () => {
    expect(resolveSsrDescriptor(manifest({ ssr: { enabled: true, entry: "https://cdn.example.com/ssr.js", hydration: "islands" } }))).toMatchObject({ hydration: "islands" });
    expect(() => resolveSsrDescriptor(manifest({ ssr: { enabled: true, entry: "https://evil.example/ssr.js" } }))).toThrow("origin");
    const worker = createServiceWorkerPolicy("users", "1.0.0", { enabled: true, assetStrategy: "stale-while-revalidate" }, ["https://cdn.example.com/a.js"]);
    expect(worker?.cacheName).toBe("camille:users:1.0.0"); expect(worker?.source).toContain("stale-while-revalidate");
    expect(worker?.source).toContain("e.waitUntil?.(update);return hit");
    expect(worker?.source).toContain("return hit");
  });

  it("generates distinct cache-first and stale-while-revalidate fetch branches without max age metadata", () => {
    const cacheFirst = createServiceWorkerPolicy("users", "1.0.0", { enabled: true, assetStrategy: "cache-first", maxAgeSeconds: 60 }, ["https://cdn.example.com/a.js"]);
    const staleWhileRevalidate = createServiceWorkerPolicy("users", "1.0.0", { enabled: true, assetStrategy: "stale-while-revalidate", maxAgeSeconds: 60 }, ["https://cdn.example.com/a.js"]);

    expect(cacheFirst?.source).toContain("if(STRATEGY==='cache-first')");
    expect(cacheFirst?.source).toContain("if(hit)return hit;return refresh()");
    expect(staleWhileRevalidate?.source).toContain("if(STRATEGY==='stale-while-revalidate')");
    expect(staleWhileRevalidate?.source).toContain("e.waitUntil?.(update);return hit");
    expect(cacheFirst?.source).not.toContain("MAX_AGE");
    expect(staleWhileRevalidate?.source).not.toContain("MAX_AGE");
  });

  it("returns stale cached responses before awaiting stale-while-revalidate refreshes", async () => {
    const cached = new Response("cached");
    let resolveNetwork: (response: Response) => void = () => undefined;
    const network = new Promise<Response>((resolve) => { resolveNetwork = resolve; });
    const cache = { match: vi.fn(async () => cached), put: vi.fn(async () => undefined), addAll: vi.fn(async () => undefined) };
    const fetcher = vi.fn(() => network);
    const caches = { open: vi.fn(async () => cache), keys: vi.fn(async () => []), delete: vi.fn(async () => true) };
    const worker = createServiceWorkerPolicy("users", "1.0.0", { enabled: true, assetStrategy: "stale-while-revalidate" }, ["https://cdn.example.com/a.js"]);
    const listeners = evaluateServiceWorker(worker?.source ?? "", { caches, fetch: fetcher });
    const waitUntil = vi.fn();
    let responsePromise: Promise<Response> | undefined;

    listeners.get("fetch")?.({ request: new Request("https://cdn.example.com/a.js"), respondWith: (promise: Promise<Response>) => { responsePromise = promise; }, waitUntil });

    await expect(responsePromise).resolves.toBe(cached);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(cache.put).not.toHaveBeenCalled();
    resolveNetwork(new Response("fresh"));
    await waitUntil.mock.calls[0]?.[0];
    expect(cache.put).toHaveBeenCalledTimes(1);
  });
});
