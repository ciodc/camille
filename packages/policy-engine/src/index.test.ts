import { describe, expect, it, vi } from "vitest";
import { PolicyEngine } from "./index.js";
describe("PolicyEngine", () => {
  it("fails closed and audits allow and deny decisions", async () => {
    const record = vi.fn(); const engine = new PolicyEngine([{ appId: "users", capability: "http", action: "GET", resource: "users-api", effect: "allow" }], { record });
    await expect(engine.authorize({ appId: "users", capability: "http", action: "GET", resource: "users-api" })).resolves.toBeUndefined();
    await expect(engine.authorize({ appId: "users", capability: "http", action: "DELETE", resource: "users-api" })).rejects.toThrow("denied");
    expect(record).toHaveBeenCalledTimes(2);
  });
});
