import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComponentRegistry } from "@camille/component-registry";
import { MicroAppRenderer } from "./index.js";

const registry = new ComponentRegistry<ComponentType<Record<string, unknown>>>()
  .register({ type: "stack", component: ({ children }) => createElement("section", null, children) })
  .register({ type: "text", component: ({ value }) => createElement("span", null, String(value)) });

const schema = {
  schemaVersion: "1.0.0",
  id: "users",
  version: "1.0.0",
  routes: [{ path: "/users", root: { type: "stack", children: [{ type: "text", props: { value: "User list" } }, { type: "text", permission: "user.admin", props: { value: "Admin" } }] } }]
};

describe("MicroAppRenderer", () => {
  it("renders a validated recursive component tree", () => {
    const html = renderToStaticMarkup(createElement(MicroAppRenderer, { schema, routePath: "/users", registry }));
    expect(html).toBe("<section><span>User list</span></section>");
  });

  it("renders permission-gated nodes when the host grants access", () => {
    const html = renderToStaticMarkup(createElement(MicroAppRenderer, { schema, routePath: "/users", registry, hasPermission: () => true }));
    expect(html).toContain("Admin");
  });

  it("rejects unvalidated input before component resolution", () => {
    expect(() => renderToStaticMarkup(createElement(MicroAppRenderer, { schema: { id: "bad" }, routePath: "/", registry }))).toThrow("Invalid MicroApp schema");
  });
});

describe("component prop contracts", () => {
  const guarded = new ComponentRegistry<ComponentType<Record<string, unknown>>>()
    .register({ type: "link", component: ({ href }) => createElement("a", { href: href as string }, "link"), urlProps: ["href"] });

  const schema = (href: string) => ({
    schemaVersion: "1.0.0", id: "users", version: "1.0.0",
    routes: [{ path: "/users", root: { type: "link", props: { href } } }]
  });

  it("screens a URL-bearing prop before the component receives it", () => {
    expect(() => renderToStaticMarkup(
      createElement(MicroAppRenderer, { schema: schema("javascript:alert(1)"), routePath: "/users", registry: guarded, hasPermission: () => true })
    )).toThrow('uses disallowed protocol "javascript:"');
  });

  it("renders a node whose props satisfy the contract", () => {
    const markup = renderToStaticMarkup(
      createElement(MicroAppRenderer, { schema: schema("https://example.com/docs"), routePath: "/users", registry: guarded, hasPermission: () => true })
    );
    expect(markup).toContain('href="https://example.com/docs"');
  });
});

describe("operational contracts", () => {
  const exploding = new ComponentRegistry<ComponentType<Record<string, unknown>>>()
    .register({ type: "stack", component: ({ children }) => createElement("section", null, children) })
    .register({ type: "heading", component: ({ text }) => createElement("h1", null, text as string) });

  const schema = (root: unknown) => ({
    schemaVersion: "1.0.0", id: "users", version: "3.2.1",
    routes: [{ path: "/users", root }]
  });

  it("keys render telemetry to the schema identity", () => {
    const events: Array<Record<string, unknown>> = [];
    renderToStaticMarkup(createElement(MicroAppRenderer, {
      schema: schema({ type: "heading", id: "title", props: { text: "Users" } }),
      routePath: "/users", registry: exploding, hasPermission: () => true,
      lifecycle: { emit: (event, context) => events.push({ event, ...context }) }
    }));
    expect(events[0]).toMatchObject({ event: "beforeRender", schemaId: "users", schemaVersion: "3.2.1" });
    expect(events.at(-1)).toMatchObject({ event: "afterRender", schemaVersion: "3.2.1" });
  });

  it("resolves message keys so one schema serves every locale", () => {
    const markup = renderToStaticMarkup(createElement(MicroAppRenderer, {
      schema: schema({ type: "heading", id: "title", props: { textKey: "users.title" } }),
      routePath: "/users", registry: exploding, hasPermission: () => true,
      translate: (key) => ({ "users.title": "Bestellungen" })[key] ?? key
    }));
    expect(markup).toContain("Bestellungen");
  });

  it("leaves props alone when the host supplies no resolver", () => {
    const markup = renderToStaticMarkup(createElement(MicroAppRenderer, {
      schema: schema({ type: "heading", id: "title", props: { text: "Users" } }),
      routePath: "/users", registry: exploding, hasPermission: () => true
    }));
    expect(markup).toContain("Users");
  });
});
