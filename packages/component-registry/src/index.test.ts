import { describe, expect, it } from "vitest";
import { ComponentPropsError, ComponentRegistry } from "./index.js";

describe("ComponentRegistry", () => {
  it("registers and resolves a component contract", () => {
    const registry = new ComponentRegistry<string>();
    registry.register({ type: "text", component: "Text", version: "1.0.0" });
    expect(registry.resolve("text")).toBe("Text");
    expect(registry.describe("text")?.version).toBe("1.0.0");
  });

  it("rejects accidental duplicate registration", () => {
    const registry = new ComponentRegistry<string>();
    registry.register({ type: "text", component: "Text" });
    expect(() => registry.register({ type: "text", component: "Other" })).toThrow('already registered');
  });

  it("fails clearly when a schema references an unknown type", () => {
    expect(() => new ComponentRegistry().resolve("missing")).toThrow('Unknown component type "missing"');
  });
});

describe("host registry emission", () => {
  it("reports the registered types so a host registry can be generated rather than hand-written", () => {
    const registry = new ComponentRegistry<string>()
      .register({ type: "stack", component: "Stack" })
      .register({ type: "chart", component: "Chart" });
    expect(registry.types()).toEqual(["stack", "chart"]);
  });
});

describe("component prop contracts", () => {
  const registry = () => new ComponentRegistry<string>()
    .register({
      type: "link",
      component: "Link",
      urlProps: ["href"],
      validateProps: (props) => (typeof props.label === "string" && props.label.length > 0 ? true : ['"label" is required'])
    })
    .register({ type: "plain", component: "Plain" });

  it("accepts props that satisfy the registration", () => {
    expect(registry().validateProps("link", { href: "https://example.com", label: "Docs" })).toMatchObject({ label: "Docs" });
  });

  it("rejects an executable protocol in a URL prop", () => {
    expect(() => registry().validateProps("link", { href: "javascript:alert(1)", label: "Docs" }))
      .toThrow('uses disallowed protocol "javascript:"');
  });

  it("allows relative URLs, which inherit the document protocol", () => {
    expect(() => registry().validateProps("link", { href: "/users", label: "Users" })).not.toThrow();
  });

  it("reports every problem at once rather than the first", () => {
    try {
      registry().validateProps("link", { href: "data:text/html,<script>", label: "" });
      throw new Error("expected rejection");
    } catch (error) {
      expect((error as ComponentPropsError).issues).toHaveLength(2);
    }
  });

  it("passes components through untouched when they declare no contract", () => {
    expect(registry().validateProps("plain", { anything: 1 })).toEqual({ anything: 1 });
  });

  it("refuses to validate props for an unregistered type", () => {
    expect(() => registry().validateProps("missing", {})).toThrow('Unknown component type "missing"');
  });
});
