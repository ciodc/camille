import { describe, expect, it } from "vitest";
import { ComponentRegistry, validateMicroAppSchema } from "./index.js";

describe("schema-page facade", () => {
  it("exposes the shared registry and schema validator", () => {
    const registry = new ComponentRegistry();
    expect(registry).toBeInstanceOf(ComponentRegistry);
    expect(validateMicroAppSchema({ schemaVersion: "1.0.0", id: "users", version: "1.0.0", routes: [{ path: "/users", root: { type: "stack" } }] })).toMatchObject({ ok: true });
  });
});
