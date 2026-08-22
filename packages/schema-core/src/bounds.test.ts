import { describe, expect, it } from "vitest";
import { checkSchemaBounds } from "./bounds.js";
import { validateMicroAppSchema } from "./index.js";
import type { MicroAppSchema } from "./types.js";

const schema = (root: unknown): MicroAppSchema => ({
  schemaVersion: "1.0.0", id: "users", version: "1.0.0",
  routes: [{ path: "/users", root }]
} as MicroAppSchema);

const nest = (depth: number): unknown =>
  depth === 0 ? { type: "leaf" } : { type: "stack", children: [nest(depth - 1)] };

describe("checkSchemaBounds", () => {
  it("accepts a tree inside every limit", () => {
    expect(checkSchemaBounds(schema({ type: "stack", children: [{ type: "table", id: "users-table" }] }))).toEqual([]);
  });

  it("rejects nesting past the maximum depth", () => {
    const issues = checkSchemaBounds(schema(nest(40)), { maxDepth: 8 });
    expect(issues[0]).toMatchObject({ keyword: "maxDepth" });
  });

  it("rejects a tree with more nodes than allowed", () => {
    const children = Array.from({ length: 50 }, (_value, index) => ({ type: "card", id: `card-${index}` }));
    const issues = checkSchemaBounds(schema({ type: "stack", children }), { maxNodes: 10 });
    expect(issues.some((issue) => issue.keyword === "maxNodes")).toBe(true);
  });

  it("rejects a payload above the byte cap", () => {
    const issues = checkSchemaBounds(schema({ type: "stack", id: "x".repeat(2048) }), { maxBytes: 512 });
    expect(issues.some((issue) => issue.keyword === "maxBytes")).toBe(true);
  });

  it("rejects duplicate ids even when ids are optional", () => {
    const issues = checkSchemaBounds(schema({ type: "stack", children: [{ type: "a", id: "same" }, { type: "b", id: "same" }] }));
    expect(issues[0]).toMatchObject({ keyword: "uniqueId" });
    expect(issues[0]!.message).toContain("/routes/0/root/children/0");
  });

  it("requires ids only when the host opts in", () => {
    const tree = schema({ type: "stack", children: [{ type: "table" }] });
    expect(checkSchemaBounds(tree)).toEqual([]);
    expect(checkSchemaBounds(tree, { requireNodeIds: true }).map((issue) => issue.keyword)).toEqual(["required", "required"]);
  });

  it("is enforced by the top-level validator", () => {
    const result = validateMicroAppSchema(schema({ type: "stack", children: [{ type: "a", id: "dup" }, { type: "b", id: "dup" }] }));
    expect(result.ok).toBe(false);
  });
});
