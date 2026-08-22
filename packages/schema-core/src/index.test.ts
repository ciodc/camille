import { describe, expect, it } from "vitest";
import { assertMicroAppSchema, validateMicroAppSchema, validateIntegratedManifest } from "./index.js";

const validSchema = {
  schemaVersion: "1.0.0",
  id: "user-center",
  version: "1.0.0",
  routes: [{ path: "/users", title: "Users", root: { type: "stack", children: [{ type: "text", props: { value: "Users" } }] } }]
};

describe("validateMicroAppSchema", () => {
  it("accepts a versioned microapp with recursively nested components", () => {
    expect(validateMicroAppSchema(validSchema)).toEqual({ ok: true, value: validSchema });
  });

  it("returns actionable paths for invalid component definitions", () => {
    const result = validateMicroAppSchema({ ...validSchema, routes: [{ path: "users", root: { props: {} } }] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((error) => error.path)).toEqual(expect.arrayContaining(["/routes/0/path", "/routes/0/root/type"]));
  });

  it("throws a schema validation error at trust boundaries", () => {
    expect(() => assertMicroAppSchema({ id: "unsafe" })).toThrow("Invalid MicroApp schema");
  });
});

describe("validateIntegratedManifest", () => {
  const valid = { manifestVersion: "1.0.0", id: "users", version: "1.2.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entry: "https://cdn.example.com/users/1.2.0/index.js", routes: [{ path: "/users", title: "Users", permission: "user.read" }], capabilities: [{ name: "navigation", version: "1.0" }], events: { publish: [{ topic: "user.selected", payloadSchema: { type: "object" } }], subscribe: [] }, services: ["users-api"], permissions: ["user.read"], allowedOrigins: ["https://cdn.example.com"], integrity: { algorithm: "sha256", digest: "YWJjZA==" }, cachePolicy: "retain" };
  it("accepts a canonical production manifest", () => expect(validateIntegratedManifest(valid)).toEqual({ ok: true, value: valid }));
  it.each([["version", "1"], ["runtimeRange", "latest"], ["routes", [{ path: "users", title: "Users" }]], ["capabilities", [{ name: "navigation", version: "v1" }]], ["allowedOrigins", ["javascript:alert(1)"]], ["integrity", { algorithm: "md5", digest: "x" }], ["cachePolicy", "forever"]])("rejects malformed %s", (key, value) => { const result = validateIntegratedManifest({ ...valid, [key]: value }); expect(result.ok).toBe(false); });
});
