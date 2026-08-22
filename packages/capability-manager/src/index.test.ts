import { describe, expect, it, vi } from "vitest";
import type { MicroAppManifest } from "@camille/bridge-core";
import { CapabilityManager } from "./index.js";
import { TopicEventBus } from "@camille/event-bus";
import { NamespacedStateStore } from "@camille/state-bridge";
const manifest: MicroAppManifest = { id: "users", version: "1.0.0", entry: "/users.js", framework: "react", routes: [{ path: "/users", title: "Users", permission: "user.read" }], capabilities: ["navigation", "events.publish", "events.subscribe", "state.read", "state.write", "theme.read", "telemetry.emit", "logger"], events: { publish: [{ topic: "user.changed", version: "1.0", payloadSchema: { type: "object" } }], subscribe: [{ topic: "user.changed", version: "1.0", payloadSchema: { type: "object" } }] }, state: { read: ["session"], write: ["users"] } };
describe("CapabilityManager", () => {
  it("creates only declared, policy-checked capabilities", async () => { const navigate = vi.fn(); const manager = new CapabilityManager({ events: new TopicEventBus(), state: new NamespacedStateStore(), navigate, canAccess: (p) => p === "user.read", theme: { color: "blue" }, telemetry: vi.fn(), logger: { info: vi.fn(), error: vi.fn() } }); const scope = manager.createScope(manifest); await scope.bridge.navigation?.go("/users"); expect(navigate).toHaveBeenCalledWith("users", "/users"); expect(scope.bridge.theme?.read()).toEqual({ color: "blue" }); expect(() => scope.bridge.state?.write("session", "x", 1)).toThrow("not allowed to write"); });
  it("rejects malformed destinations and all calls after revoke", async () => { const manager = new CapabilityManager({ events: new TopicEventBus(), state: new NamespacedStateStore(), navigate: vi.fn(), canAccess: () => true, theme: {}, telemetry: vi.fn(), logger: { info: vi.fn(), error: vi.fn() } }); const scope = manager.createScope(manifest); await expect(scope.bridge.navigation?.go("admin")).rejects.toThrow("must be absolute"); scope.revoke(); expect(() => scope.bridge.theme?.read()).toThrow("revoked"); });
});

it("delegates cross-app navigation to the master policy", async () => {
  const navigate = vi.fn();
  const manager = new CapabilityManager({ events: new TopicEventBus(), state: new NamespacedStateStore(), navigate, canAccess: () => true, theme: {}, telemetry: vi.fn(), logger: { info: vi.fn(), error: vi.fn() } });
  const scope = manager.createScope({ id: "users", version: "1.0.0", entry: "users.js", framework: "react", routes: [{ path: "/users", title: "Users" }], capabilities: ["navigation"] });
  await scope.bridge.navigation?.go("/analytics");
  expect(navigate).toHaveBeenCalledWith("users", "/analytics");
});

it("policy-checks granted platform services", async () => {
  const authorize = vi.fn(async () => undefined); const request = vi.fn(async () => "ok"); const telemetry = vi.fn();
  const manager = new CapabilityManager({ events: new TopicEventBus(), state: new NamespacedStateStore(), navigate: vi.fn(), canAccess: () => true, theme: {}, telemetry, logger: { info: vi.fn(), error: vi.fn() }, authorize, services: { http: { request }, storage: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, config: { get: vi.fn() }, featureFlags: { enabled: vi.fn() }, i18n: { translate: vi.fn() }, dialog: { confirm: vi.fn() }, notification: { show: vi.fn() } } });
  const scope = manager.createScope({ id: "users", version: "1.0.0", entry: "users.js", framework: "react", routes: [{ path: "/users", title: "Users" }], capabilities: ["http"] });
  await scope.bridge.http?.request("https://api.example.com/users");
  expect(authorize).toHaveBeenCalledWith(expect.objectContaining({ appId: "users", capability: "http", action: "GET", resource: "https://api.example.com" }));
  expect(telemetry).toHaveBeenCalledWith("users", "capability.http.GET", { instanceId: "users-1", resource: "https://api.example.com" });
  scope.revoke(); await expect(scope.bridge.http?.request("https://api.example.com/users")).rejects.toThrow("revoked"); expect(scope.bridge.storage).toBeUndefined();
});

describe("manifest-declared event topics", () => {
  const manifest = {
    id: "users",
    capabilities: ["events.publish", "events.subscribe"],
    events: {
      publish: [{ topic: "user.selected", version: "1.0", payloadSchema: { type: "object" } }],
      subscribe: [{ topic: "ops.ping", version: "1.0", payloadSchema: { type: "object" } }]
    }
  } as never;

  const dependencies = () => ({
    events: new TopicEventBus(),
    state: new NamespacedStateStore(),
    navigate: async () => undefined,
    canAccess: () => true,
    theme: {},
    telemetry: () => undefined,
    logger: console
  });

  it("grants the topics the manifest declares", () => {
    const { bridge } = new CapabilityManager(dependencies()).createScope(manifest, { appId: "users", instanceId: "users-1" });
    // The manifest declares descriptors; the scope is keyed by topic. Passing descriptors through
    // put objects in the allow-set and refused every declared topic.
    expect(() => bridge.events!.publish("user.selected", { id: "ORD-1" })).not.toThrow();
    expect(() => bridge.events!.subscribe("ops.ping", () => undefined)).not.toThrow();
  });

  it("still refuses a topic the manifest does not declare", () => {
    const { bridge } = new CapabilityManager(dependencies()).createScope(manifest, { appId: "users", instanceId: "users-1" });
    expect(() => bridge.events!.publish("billing.charged", {})).toThrow("not allowed to publish");
  });

  it("partitions events by tenant when the host supplies one", () => {
    const events = new TopicEventBus();
    const state = new NamespacedStateStore();
    const scopeFor = (tenant: string) =>
      new CapabilityManager({ ...dependencies(), events, state, partition: () => tenant })
        .createScope(manifest, { appId: "users", instanceId: "users-1" }).bridge;
    const acme = scopeFor("acme");
    const contoso = scopeFor("contoso");
    const seen: string[] = [];
    contoso.events!.subscribe("ops.ping", () => seen.push("contoso"));
    acme.events!.subscribe("ops.ping", () => seen.push("acme"));
    new CapabilityManager({ ...dependencies(), events, state, partition: () => "acme" })
      .createScope({ ...manifest, events: { publish: [{ topic: "ops.ping", version: "1.0", payloadSchema: {} }] } } as never, { appId: "pinger", instanceId: "p-1" })
      .bridge.events!.publish("ops.ping", {});
    expect(seen).toEqual(["acme"]);
  });
});

describe("a schema-validated manifest", () => {
  // The shape the JSON Schema actually produces: capabilities and events as descriptors.
  const validated = {
    manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0",
    framework: "react", entry: "https://cdn.example.com/users.js",
    capabilities: [{ name: "navigation", version: "1.0" }, { name: "events.publish", version: "1.0" }, { name: "state.read", version: "1.0" }],
    events: { publish: [{ topic: "user.selected", version: "1.0", payloadSchema: { type: "object" } }] },
    state: { read: ["users"] },
    routes: [{ path: "/users", title: "Users" }]
  } as never;

  it("grants every capability the manifest declares", () => {
    const { bridge } = new CapabilityManager({
      events: new TopicEventBus(), state: new NamespacedStateStore(),
      navigate: async () => undefined, canAccess: () => true, theme: {}, telemetry: () => undefined, logger: console
    }).createScope(validated, { appId: "users", instanceId: "users-1" });

    // Descriptors in the grant set meant every lookup missed and the bridge came back empty.
    expect(bridge.navigation).toBeDefined();
    expect(bridge.events).toBeDefined();
    expect(bridge.state).toBeDefined();
    expect(() => bridge.events!.publish("user.selected", { id: "ORD-1" })).not.toThrow();
  });

  it("still withholds a capability the manifest does not declare", () => {
    const { bridge } = new CapabilityManager({
      events: new TopicEventBus(), state: new NamespacedStateStore(),
      navigate: async () => undefined, canAccess: () => true, theme: {}, telemetry: () => undefined, logger: console
    }).createScope(validated, { appId: "users", instanceId: "users-1" });
    expect(bridge.storage).toBeUndefined();
    expect(bridge.http).toBeUndefined();
  });
});
