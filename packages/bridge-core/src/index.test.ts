import { describe, expect, it } from "vitest";
import { declaredIsolationMode, declaredName, declaredTopic } from "./index.js";

// The JSON Schema requires descriptors; these types once said bare strings. Reading a descriptor as
// a string produced "[object Object]" for isolation and object keys in the capability grant set,
// so a validated manifest silently lost every capability and never reached iframe isolation.
describe("manifest declarations", () => {
  it("reads a capability from either form", () => {
    expect(declaredName("navigation")).toBe("navigation");
    expect(declaredName({ name: "storage", version: "1.0" })).toBe("storage");
  });

  it("reads an event topic from either form", () => {
    expect(declaredTopic("user.selected")).toBe("user.selected");
    expect(declaredTopic({ topic: "user.selected", version: "1.0" })).toBe("user.selected");
  });

  it("resolves isolation from either form, defaulting to shadow-dom", () => {
    expect(declaredIsolationMode(undefined)).toBe("shadow-dom");
    expect(declaredIsolationMode("iframe")).toBe("iframe");
    expect(declaredIsolationMode({ mode: "iframe", sandbox: ["allow-scripts"] })).toBe("iframe");
  });

  it("never yields a stringified object, which is what silently disabled iframe isolation", () => {
    const declaration = { mode: "iframe" } as const;
    expect(String(declaration)).toBe("[object Object]");
    expect(declaredIsolationMode(declaration)).toBe("iframe");
  });
});
