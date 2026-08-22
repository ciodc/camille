import { describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { CatalogVerificationError, DynamicCatalogResolver, EmbeddedRouteSynchronizer, HealthRollbackController, MemoryLastKnownGoodStore, PersistentLastKnownGoodStore, SsrFragmentCoordinator, TransportHealthReporter, WebCryptoCatalogVerifier, catalogSigningPayload, type RouteEndpoint } from "./control-plane.js";

function endpoint(path: string): RouteEndpoint & { emit(route: { path: string }): void; replaced: string[] } {
  const listeners = new Set<(route: { path: string }) => void>();
  return { replaced: [], current: () => ({ path }), replace(route) { this.replaced.push(route.path); path = route.path; }, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, emit(route) { path = route.path; for (const listener of listeners) listener(route); } };
}
const manifest = (overrides: Partial<IntegratedMicroAppManifest> = {}): IntegratedMicroAppManifest => ({ manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entry: "https://cdn.example.com/users.js", routes: [{ path: "/users", title: "Users" }], capabilities: [], allowedOrigins: ["https://cdn.example.com"], ...overrides });

describe("platform control plane", () => {
  it("synchronizes embedded routes without ownership loops", async () => {
    const host = endpoint("/sap/users/42"); const child = endpoint("/");
    const stop = new EmbeddedRouteSynchronizer().connect({ mode: "memory", basePath: "/sap", sync: "path" }, host, child);
    await Promise.resolve(); expect(child.replaced).toContain("/users/42"); child.emit({ path: "/suppliers" }); await Promise.resolve(); expect(host.replaced).toContain("/sap/suppliers"); stop();
  });

  it("resolves signed catalogs and returns last-known-good during outages", async () => {
    const store = new MemoryLastKnownGoodStore();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ appId: "users", channels: { stable: { version: "1.0.0", manifestUrl: "https://cdn.example.com/users/1.0.0/manifest.json" }, canary: { version: "1.1.0", manifestUrl: "https://cdn.example.com/users/1.1.0/manifest.json" } }, rollout: { canaryChannel: "canary", canaryPercent: 100 }, signature: "signed" }), { status: 200 }));
    const resolver = new DynamicCatalogResolver({ allowedOrigins: ["https://catalog.example.com", "https://cdn.example.com"], fetcher, verifier: { verify: (record) => record.signature === "signed" }, lastKnownGood: store });
    expect((await resolver.resolve("https://catalog.example.com/users.json", { subjectId: "u1" })).version).toBe("1.1.0");
    fetcher.mockRejectedValueOnce(new Error("offline")); expect((await resolver.resolve("https://catalog.example.com/users.json", { subjectId: "u1" })).version).toBe("1.1.0");
  });

  it("requires a verifier unless unsigned catalogs are explicitly opted into", () => {
    expect(() => new DynamicCatalogResolver({ allowedOrigins: ["https://catalog.example.com"] })).toThrow("requires a CatalogVerifier");
    expect(() => new DynamicCatalogResolver({ allowedOrigins: ["https://catalog.example.com"], allowUnsignedCatalogs: true })).not.toThrow();
  });

  it("fails closed on signature failure instead of downgrading to last-known-good", async () => {
    const store = new MemoryLastKnownGoodStore();
    await store.set("users", { version: "1.0.0", manifestUrl: "https://cdn.example.com/users/1.0.0/manifest.json" });
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ appId: "users", channels: { stable: { version: "9.9.9", manifestUrl: "https://cdn.example.com/users/9.9.9/manifest.json" } }, signature: "forged" }), { status: 200 }));
    const resolver = new DynamicCatalogResolver({ allowedOrigins: ["https://catalog.example.com", "https://cdn.example.com"], fetcher, verifier: { verify: () => false }, lastKnownGood: store });
    // A forged record must not be able to force a silent rollback to an older channel.
    await expect(resolver.resolve("https://catalog.example.com/users.json", { subjectId: "u1" })).rejects.toThrow(CatalogVerificationError);
  });

  it("verifies detached signatures with a host-owned public key", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    const record = { appId: "users", channels: { stable: { version: "1.0.0", manifestUrl: "https://cdn.example.com/users/1.0.0/manifest.json" } }, issuedAt: new Date().toISOString() };
    const raw = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, catalogSigningPayload(record));
    const signature = btoa(String.fromCharCode(...new Uint8Array(raw)));
    const verifier = new WebCryptoCatalogVerifier({ keys: [pair.publicKey] });
    expect(await verifier.verify({ ...record, signature })).toBe(true);
    expect(await verifier.verify({ ...record, signature, appId: "tampered" })).toBe(false);
    expect(await verifier.verify(record)).toBe(false);
  });

  it("rejects signed records older than the configured freshness window", async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
    const record = { appId: "users", channels: { stable: { version: "1.0.0", manifestUrl: "https://cdn.example.com/x.json" } }, issuedAt: new Date(0).toISOString() };
    const raw = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, catalogSigningPayload(record));
    const verifier = new WebCryptoCatalogVerifier({ keys: [pair.publicKey], maxAgeMs: 60_000, now: () => 3_600_000 });
    expect(await verifier.verify({ ...record, signature: btoa(String.fromCharCode(...new Uint8Array(raw))) })).toBe(false);
  });

  it("keeps last-known-good across a reload and discards malformed entries", async () => {
    const backing = new Map<string, string>();
    const storage = { getItem: (key: string) => backing.get(key) ?? null, setItem: (key: string, value: string) => void backing.set(key, value), removeItem: (key: string) => void backing.delete(key) };
    const channel = { version: "1.0.0", manifestUrl: "https://cdn.example.com/users/1.0.0/manifest.json" };
    await new PersistentLastKnownGoodStore(storage).set("users", channel);
    // A fresh instance models the page reload that clears an in-memory store.
    expect(await new PersistentLastKnownGoodStore(storage).get("users")).toEqual(channel);
    backing.set("camille:lkg:users", "{not json");
    expect(await new PersistentLastKnownGoodStore(storage).get("users")).toBeUndefined();
    expect(backing.has("camille:lkg:users")).toBe(false);
  });

  it("reports health centrally so the fleet decision is not made per browser", async () => {
    const sent: unknown[] = [];
    const fetcher = vi.fn(async (_url: string, init: { body?: BodyInit | null }) => { sent.push(JSON.parse(String(init.body))); return new Response("", { status: 202 }); });
    const reporter = new TransportHealthReporter({ endpoint: "https://health.example.com/reports", fetcher });
    const rollback = new HealthRollbackController(3, reporter);

    // A healthy report batches; an unhealthy one leaves immediately, because its value is arriving
    // before the next user meets the same version.
    rollback.report("users", true, undefined, { version: "1.2.0" });
    expect(fetcher).not.toHaveBeenCalled();
    rollback.report("users", false, undefined, { version: "1.2.0", reason: "mount timeout" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sent[0]).toMatchObject({ reports: [expect.objectContaining({ appId: "users", healthy: true }), expect.objectContaining({ healthy: false, reason: "mount timeout" })] });
  });

  it("keeps local fallback as a last resort, not the fleet decision", () => {
    const rollback = new HealthRollbackController(2);
    const fallback = { version: "0.9.0", manifestUrl: "https://cdn.example.com/users/0.9.0/manifest.json" };
    expect(rollback.report("users", false, fallback)).toBeUndefined();
    expect(rollback.report("users", false, fallback)).toEqual(fallback);
    // Recovery clears the local count; the authoritative signal remains the catalog kill switch.
    expect(rollback.report("users", true, fallback)).toBeUndefined();
    expect(rollback.report("users", false, fallback)).toBeUndefined();
  });

  it("triggers health rollback at threshold and retrieves bounded SSR fragments", async () => {
    const fallback = { version: "0.9.0", manifestUrl: "https://cdn.example.com/users/0.9.0/manifest.json" }; const rollback = new HealthRollbackController(2);
    expect(rollback.report("users", false, fallback)).toBeUndefined(); expect(rollback.report("users", false, fallback)).toEqual(fallback);
    const coordinator = new SsrFragmentCoordinator({ fetcher: vi.fn(async () => new Response("<section>Users</section>", { status: 200, headers: { "content-type": "text/html" } })), maxBytes: 1024 });
    expect(await coordinator.render(manifest({ ssr: { enabled: true, entry: "https://cdn.example.com/users/ssr", hydration: "islands" } }), { url: "/users" })).toMatchObject({ hydration: "islands" });
  });
});

describe("health reporting durability", () => {
  it("keeps a batch when the collector is unreachable and retries it", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn()
        .mockRejectedValueOnce(new Error("collector down"))
        .mockResolvedValueOnce(new Response("", { status: 202 }));
      const reporter = new TransportHealthReporter({ endpoint: "https://health.example.com/r", fetcher, flushIntervalMs: 100 });
      reporter.report({ appId: "users", healthy: false, at: new Date().toISOString() });
      await vi.advanceTimersByTimeAsync(1);
      expect(fetcher).toHaveBeenCalledTimes(1);

      // The report that drives the kill switch must survive the outage, not vanish with it.
      await vi.advanceTimersByTimeAsync(200);
      expect(fetcher).toHaveBeenCalledTimes(2);
      const resent = JSON.parse(String((fetcher.mock.calls[1]![1] as { body: string }).body));
      expect(resent.reports).toEqual([expect.objectContaining({ appId: "users", healthy: false })]);
    } finally { vi.useRealTimers(); }
  });

  it("treats a non-2xx response as a failure rather than success", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async () => new Response("nope", { status: 503 }));
      const reporter = new TransportHealthReporter({ endpoint: "https://health.example.com/r", fetcher, flushIntervalMs: 100, maxRetries: 1 });
      reporter.report({ appId: "users", healthy: false, at: new Date().toISOString() });
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(fetcher).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("stops retrying rather than pinning the queue against a dead collector", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn(async () => { throw new Error("down"); });
      const reporter = new TransportHealthReporter({ endpoint: "https://health.example.com/r", fetcher, flushIntervalMs: 10, maxRetries: 2 });
      reporter.report({ appId: "users", healthy: false, at: new Date().toISOString() });
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetcher.mock.calls.length).toBeLessThanOrEqual(4);
    } finally { vi.useRealTimers(); }
  });
});
