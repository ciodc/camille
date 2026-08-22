import { describe, expect, it } from "vitest";
import { PermissionEngine } from "./index.js";

describe("PermissionEngine", () => {
  it("grants explicit RBAC permissions", () => {
    const permissions = new PermissionEngine({ permissions: ["user.read"] });
    expect(permissions.has("user.read")).toBe(true);
    expect(permissions.has("user.delete")).toBe(false);
  });

  it("supports host-owned ABAC policies without weakening RBAC", () => {
    const permissions = new PermissionEngine({ permissions: [], attributes: { department: "finance" } });
    permissions.registerPolicy("expense.approve", ({ attributes }) => attributes.department === "finance");
    expect(permissions.has("expense.approve")).toBe(true);
    expect(permissions.has("user.delete")).toBe(false);
  });
  it("notifies listeners when the subject is replaced", () => {
    const permissions = new PermissionEngine({ permissions: ["user.read"] });
    const snapshots: string[][] = [];
    permissions.onChange((subject) => snapshots.push([...subject.permissions]));
    permissions.replaceSubject({ permissions: ["user.write"] });
    expect(permissions.has("user.read")).toBe(false);
    expect(permissions.has("user.write")).toBe(true);
    expect(snapshots).toEqual([["user.write"]]);
  });

});
