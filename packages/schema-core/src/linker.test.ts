import { describe, expect, it } from "vitest";
import { SchemaLinkError, assertLinkedSchema, linkSchema } from "./linker.js";
import type { MicroAppSchema } from "./types.js";

const registry = {
  components: ["stack", "heading", "data-table", "button"],
  dataSources: ["user.list"],
  permissions: ["user.read", "user.create"]
};

const schema = (root: unknown, routeExtra: Record<string, unknown> = {}): MicroAppSchema => ({
  schemaVersion: "1.0.0", id: "users", version: "1.0.0",
  routes: [{ path: "/users", root, ...routeExtra }]
} as MicroAppSchema);

describe("linkSchema", () => {
  it("resolves a schema whose symbols are all registered", () => {
    const tree = { type: "stack", children: [{ type: "data-table", dataSource: { name: "user.list" } }, { type: "button" }] };
    expect(linkSchema(schema(tree), registry)).toEqual([]);
  });

  it("reports an unregistered component type with its path", () => {
    const issues = linkSchema(schema({ type: "stack", children: [{ type: "chart" }] }), registry);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: "/routes/0/root/children/0/type", keyword: "unknownComponent" });
    expect(issues[0]!.message).toContain('"chart" is not registered');
  });

  it("suggests the closest registered name for a likely typo", () => {
    const issues = linkSchema(schema({ type: "datatable" }), registry);
    expect(issues[0]!.message).toContain('Did you mean "data-table"?');
  });

  it("does not invent a suggestion for a genuinely unrelated name", () => {
    const issues = linkSchema(schema({ type: "chart" }), registry);
    expect(issues[0]!.message).not.toContain("Did you mean");
  });

  it("reports an unregistered data source", () => {
    const issues = linkSchema(schema({ type: "data-table", dataSource: { name: "user.archive" } }), registry);
    expect(issues[0]).toMatchObject({ path: "/routes/0/root/dataSource/name", keyword: "unknownDataSource" });
  });

  it("checks permissions only when the host asks for it", () => {
    const tree = { type: "button", permission: "user.delete" };
    expect(linkSchema(schema(tree), registry)).toEqual([]);
    const strict = linkSchema(schema(tree), registry, { strictPermissions: true });
    expect(strict[0]).toMatchObject({ keyword: "unknownPermission" });
  });

  it("checks route-level required permissions under strict mode", () => {
    const issues = linkSchema(schema({ type: "stack" }, { requiredPermissions: ["user.read", "user.admin"] }), registry, { strictPermissions: true });
    expect(issues).toHaveLength(1);
    expect(issues[0]!.path).toBe("/routes/0/requiredPermissions/1");
  });

  it("collects every unresolved symbol rather than stopping at the first", () => {
    const tree = { type: "grid", children: [{ type: "metric" }, { type: "chart", dataSource: { name: "ops.latency" } }] };
    expect(linkSchema(schema(tree), registry)).toHaveLength(4);
  });

  it("throws with every issue attached when asserted", () => {
    expect(() => assertLinkedSchema(schema({ type: "chart" }), registry)).toThrow(SchemaLinkError);
    try { assertLinkedSchema(schema({ type: "chart" }), registry); }
    catch (error) { expect((error as SchemaLinkError).issues).toHaveLength(1); }
  });
});
