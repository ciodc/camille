import { describe, expect, it } from "vitest";
import { diffSchemas } from "./diff.js";
import type { MicroAppSchema } from "./types.js";

const base = (root: unknown, routeExtra: Record<string, unknown> = {}): MicroAppSchema => ({
  schemaVersion: "1.0.0", id: "users", version: "1.0.0",
  routes: [{ path: "/users", root, ...routeExtra }]
} as MicroAppSchema);

const tree = { type: "stack", id: "root", children: [{ type: "data-table", id: "table", dataSource: { name: "user.list" }, props: { dense: true } }] };

describe("diffSchemas", () => {
  it("reports an unchanged schema as additive and compatible", () => {
    const diff = diffSchemas(base(tree), base(structuredClone(tree)));
    expect(diff).toMatchObject({ kind: "additive", compatible: true, changes: [] });
  });

  it("treats an added prop as additive", () => {
    const next = structuredClone(tree);
    next.children[0]!.props = { dense: true, striped: true };
    expect(diffSchemas(base(tree), base(next))).toMatchObject({ kind: "additive", compatible: true });
  });

  it("treats a changed prop value as behavioral", () => {
    const next = structuredClone(tree);
    next.children[0]!.props = { dense: false };
    const diff = diffSchemas(base(tree), base(next));
    expect(diff.kind).toBe("behavioral");
    expect(diff.compatible).toBe(true);
  });

  it("treats a removed prop as breaking", () => {
    const next = structuredClone(tree);
    next.children[0]!.props = {};
    const diff = diffSchemas(base(tree), base(next));
    expect(diff).toMatchObject({ kind: "breaking", compatible: false });
  });

  it("treats a changed component type as breaking", () => {
    const next = structuredClone(tree);
    next.children[0]!.type = "grid";
    expect(diffSchemas(base(tree), base(next)).kind).toBe("breaking");
  });

  it("treats a removed route as breaking, since deep links point at it", () => {
    const next = { ...base(tree), routes: [{ path: "/archive", root: tree }] } as MicroAppSchema;
    const diff = diffSchemas(base(tree), next);
    expect(diff.kind).toBe("breaking");
    expect(diff.changes.some((change) => change.message.includes('route "/users" was removed'))).toBe(true);
  });

  it("treats an added route as additive", () => {
    const next = { ...base(tree), routes: [{ path: "/users", root: tree }, { path: "/archive", root: tree }] } as MicroAppSchema;
    expect(diffSchemas(base(tree), next)).toMatchObject({ kind: "additive", compatible: true });
  });

  it("treats a newly required permission as breaking", () => {
    const diff = diffSchemas(base(tree), base(tree, { requiredPermissions: ["user.admin"] }));
    expect(diff.kind).toBe("breaking");
  });

  it("treats newly gating a visible node as breaking", () => {
    const next = structuredClone(tree);
    next.children[0]!.permission = "user.admin";
    expect(diffSchemas(base(tree), base(next)).kind).toBe("breaking");
  });

  it("treats a removed data source as breaking and a swapped one as behavioral", () => {
    const removed = structuredClone(tree);
    delete removed.children[0]!.dataSource;
    expect(diffSchemas(base(tree), base(removed)).kind).toBe("breaking");

    const swapped = structuredClone(tree);
    swapped.children[0]!.dataSource = { name: "user.archive" };
    expect(diffSchemas(base(tree), base(swapped)).kind).toBe("behavioral");
  });

  it("tracks nodes by id, so reusering siblings is not a removal", () => {
    const reusered = { type: "stack", id: "root", children: [{ type: "button", id: "b" }, { type: "heading", id: "h" }] };
    const original = { type: "stack", id: "root", children: [{ type: "heading", id: "h" }, { type: "button", id: "b" }] };
    expect(diffSchemas(base(original), base(reusered))).toMatchObject({ kind: "additive", compatible: true });
  });

  it("treats a wire version change as breaking", () => {
    const next = { ...base(tree), schemaVersion: "2.0.0" } as MicroAppSchema;
    expect(diffSchemas(base(tree), next).kind).toBe("breaking");
  });
});
