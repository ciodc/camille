import { describe, expect, it, vi } from "vitest";
import { CircuitBreaker, HealthRegistry, LoadBudget, Telemetry } from "./index.js";
describe("operations primitives", () => {
  it("propagates correlation and records timed spans", async () => { const emit = vi.fn(); const telemetry = new Telemetry({ emit }, () => 10); await telemetry.span("mount", { appId: "users", correlationId: "c1" }, async () => "ok"); expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ name: "mount", durationMs: 0, correlationId: "c1", status: "ok" })); });
  it("tracks health and load budgets", () => { const health = new HealthRegistry(); health.set("users", "degraded", "slow"); expect(health.get("users")?.status).toBe("degraded"); expect(() => new LoadBudget({ mountMs: 10 }).assert("mount", 11)).toThrow("budget"); });
  it("opens and recovers a circuit breaker", async () => { let now = 0; const breaker = new CircuitBreaker({ failureThreshold: 2, resetMs: 10 }, () => now); const fail = async () => { throw new Error("x"); }; await expect(breaker.execute(fail)).rejects.toThrow(); await expect(breaker.execute(fail)).rejects.toThrow(); await expect(breaker.execute(async () => "ok")).rejects.toThrow("open"); now = 11; await expect(breaker.execute(async () => "ok")).resolves.toBe("ok"); expect(breaker.state).toBe("closed"); });
});

describe("Telemetry export isolation", () => {
  it("does not let a slow exporter block the operation it measures", async () => {
    let release!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const telemetry = new Telemetry({ emit: () => blocked });
    const started = Date.now();
    await telemetry.span("microapp.mount", {}, () => "mounted");
    // The span resolves while the exporter is still pending.
    expect(Date.now() - started).toBeLessThan(50);
    release();
    await telemetry.flush();
  });

  it("does not surface exporter failures as operation failures", async () => {
    const onExportError = vi.fn();
    const telemetry = new Telemetry({ emit: () => { throw new Error("collector down"); } }, { onExportError });
    await expect(telemetry.span("microapp.mount", {}, () => "mounted")).resolves.toBe("mounted");
    await telemetry.flush();
    expect(onExportError).toHaveBeenCalled();
  });

  it("drops records rather than growing without bound", async () => {
    const onDropped = vi.fn();
    const telemetry = new Telemetry({ emit: () => new Promise(() => {}) }, { queueLimit: 2, onDropped });
    for (let index = 0; index < 5; index++) await telemetry.span(`span-${index}`, {}, () => index);
    expect(telemetry.droppedCount).toBe(3);
    expect(onDropped).toHaveBeenCalled();
  });
});
