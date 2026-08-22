import { describe, expect, it, vi } from "vitest";
import { MemoryKeyValueStore, createPlatformServices } from "./index.js";
describe("platform services", () => {
  it("enforces HTTP and storage scope and exposes immutable configuration", async () => {
    const authorize = vi.fn(async () => undefined); const fetcher = vi.fn(async () => new Response("ok"));
    const auditRejected = vi.fn(); const services = createPlatformServices({ appId: "users", authorize, fetcher, httpOrigins: ["https://api.example.com"], storageNamespaces: ["users"], config: { region: "sg" }, flags: { beta: true }, messages: { hello: "Hello" }, auditRejected });
    await services.http.request("https://api.example.com/users", { method: "GET" });
    await expect(services.http.request("https://evil.example/users")).rejects.toThrow("origin");
    services.storage.set("users", "selected", "1"); expect(services.storage.get("users", "selected")).toBe("1");
    expect(() => services.storage.set("admin", "x", 1)).toThrow("namespace"); expect(auditRejected).toHaveBeenCalledTimes(2);
    expect(services.config.get("region")).toBe("sg"); expect(services.featureFlags.enabled("beta")).toBe(true); expect(services.i18n.translate("hello")).toBe("Hello");
  });
});

describe("durable storage scoping", () => {
  const base = { appId: "users", authorize: () => {}, fetcher: globalThis.fetch, httpOrigins: [], storageNamespaces: ["ns"], config: {}, flags: {}, messages: {} };

  it("keeps one subject's data out of another's, on a shared durable store", () => {
    const shared = new MemoryKeyValueStore();
    createPlatformServices({ ...base, subjectId: "user-a", storage: shared }).storage.set("ns", "draft", "a-secret");
    const asUserB = createPlatformServices({ ...base, subjectId: "user-b", storage: shared });
    expect(asUserB.storage.get("ns", "draft")).toBeUndefined();
  });

  it("separates the same subject acting in different tenants", () => {
    const shared = new MemoryKeyValueStore();
    createPlatformServices({ ...base, subjectId: "user-a", tenantId: "acme", storage: shared }).storage.set("ns", "draft", "acme-data");
    const other = createPlatformServices({ ...base, subjectId: "user-a", tenantId: "initech", storage: shared });
    expect(other.storage.get("ns", "draft")).toBeUndefined();
  });

  it("returns the same subject's own data", () => {
    const shared = new MemoryKeyValueStore();
    createPlatformServices({ ...base, subjectId: "user-a", storage: shared }).storage.set("ns", "draft", "mine");
    expect(createPlatformServices({ ...base, subjectId: "user-a", storage: shared }).storage.get("ns", "draft")).toBe("mine");
  });

  it("clears only what this subject stored for this app", () => {
    const shared = new MemoryKeyValueStore();
    const a = createPlatformServices({ ...base, subjectId: "user-a", storage: shared });
    const b = createPlatformServices({ ...base, subjectId: "user-b", storage: shared });
    a.storage.set("ns", "draft", "a"); b.storage.set("ns", "draft", "b");
    a.storage.clear();
    expect(a.storage.get("ns", "draft")).toBeUndefined();
    expect(b.storage.get("ns", "draft")).toBe("b");
  });
});
