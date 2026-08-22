import { describe, expect, it, vi } from "vitest";
import type { MicroAppManifest, MicroAppModule } from "@camille/bridge-core";
import { LoadBudgetError } from "@camille/observability";
import { SandboxRuntime, SandboxRuntimeError } from "./index.js";

const manifest: MicroAppManifest = { id: "users", version: "1.0.0", entry: "/x.js", framework: "react", routes: [{ path: "/users", title: "Users" }], capabilities: [] };
const host = () => ({ shadowRoot: {} as ShadowRoot, target: {} as HTMLElement, destroy: vi.fn() });

describe("SandboxRuntime", () => {
  it("mounts into the isolated target with instance identity and revokes everything on unmount", async () => {
    const revoke = vi.fn(); const cleanup = vi.fn(); const module: MicroAppModule = { mount: vi.fn((context) => { expect(context.instanceId).toBe("primary"); context.cleanup.add(cleanup); }), unmount: vi.fn() };
    const runtime = new SandboxRuntime({ createScope: () => ({ bridge: {}, revoke }) } as never, host);
    const instance = await runtime.mount(manifest, module, {} as HTMLElement, "primary");
    expect(instance).toMatchObject({ appId: "users", instanceId: "primary", state: "mounted" });
    await instance.unmount(); expect(cleanup).toHaveBeenCalled(); expect(revoke).toHaveBeenCalled(); expect(instance.state).toBe("destroyed");
  });

  it("supports bootstrap, activate, suspend, resume, snapshot, restore, and unmount", async () => {
    const module: MicroAppModule = { bootstrap: vi.fn(), mount: vi.fn(), activate: vi.fn(), suspend: vi.fn(), resume: vi.fn(), snapshot: vi.fn(() => ({ page: 2 })), restore: vi.fn(), unmount: vi.fn() };
    const runtime = new SandboxRuntime({ createScope: () => ({ bridge: {}, revoke: vi.fn() }) } as never, host);
    const instance = await runtime.mount(manifest, module, {} as HTMLElement);
    await instance.activate(); await instance.suspend(); expect(instance.state).toBe("suspended"); await instance.resume(); expect(instance.state).toBe("active");
    expect(await instance.snapshot()).toEqual({ page: 2 }); await instance.restore({ page: 3 }); expect(module.restore).toHaveBeenCalledWith({ page: 3 }); await instance.unmount();
  });

  it("enforces single and multiple instance policies", async () => {
    const module: MicroAppModule = { mount: vi.fn(), unmount: vi.fn() };
    const runtime = new SandboxRuntime({ createScope: () => ({ bridge: {}, revoke: vi.fn() }) } as never, host);
    const first = await runtime.mount(manifest, module, {} as HTMLElement, "one");
    await expect(runtime.mount(manifest, module, {} as HTMLElement, "two")).rejects.toThrow("Instance limit");
    await first.unmount();
    const multi = { ...manifest, instancePolicy: { multiple: true, maximum: 2 } };
    const a = await runtime.mount(multi, module, {} as HTMLElement, "a"); const b = await runtime.mount(multi, module, {} as HTMLElement, "b"); expect(a.instanceId).not.toBe(b.instanceId);
  });

  it("contains mount failures and reports lifecycle phase", async () => {
    const revoke = vi.fn(); const destroy = vi.fn(); const runtime = new SandboxRuntime({ createScope: () => ({ bridge: {}, revoke }) } as never, () => ({ shadowRoot: {} as ShadowRoot, target: {} as HTMLElement, destroy }));
    await expect(runtime.mount(manifest, { mount: () => { throw new Error("boom"); }, unmount: vi.fn() }, {} as HTMLElement)).rejects.toEqual(expect.objectContaining<SandboxRuntimeError>({ appId: "users", phase: "mount" }));
    expect(revoke).toHaveBeenCalled(); expect(destroy).toHaveBeenCalled();
  });

  it("marks budget violations as degraded with instance correlation telemetry", async () => {
    const health = { set: vi.fn() }; const telemetry = { span: vi.fn(async (_name, _context, operation) => operation()) }; const budget = { assert: vi.fn((phase: string) => { if (phase === "mount") throw new LoadBudgetError("mount", 11, 10); }) };
    const runtime = new SandboxRuntime({ createScope: () => ({ bridge: {}, revoke: vi.fn() }) } as never, host, {}, { health: health as never, telemetry: telemetry as never, budget: budget as never, correlationId: () => "c1" });
    await expect(runtime.mount(manifest, { mount: vi.fn(), unmount: vi.fn() }, {} as HTMLElement)).rejects.toThrow("budget");
    expect(telemetry.span).toHaveBeenCalledWith("microapp.mount", expect.objectContaining({ correlationId: "c1", attributes: { instanceId: "users-1" } }), expect.any(Function));
    expect(health.set).toHaveBeenCalledWith("users:users-1", "degraded", expect.any(String));
  });
});
