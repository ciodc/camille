import { createSSRApp, defineComponent, h, type Component } from "vue";
import { renderToString } from "@vue/server-renderer";
import { describe, expect, it } from "vitest";
import { ComponentRegistry } from "@camille/component-registry";
import { createMicroAppRenderer } from "./index.js";

const registry = new ComponentRegistry<Component>()
  .register({ type: "stack", component: defineComponent({ setup: (_, { slots }) => () => h("section", slots.default?.()) }) })
  .register({ type: "text", component: defineComponent({ props: { value: String }, setup: (props) => () => h("span", props.value) }) });

const schema = {
  schemaVersion: "1.0.0",
  id: "users",
  version: "1.0.0",
  routes: [{ path: "/users", root: { type: "stack", children: [{ type: "text", props: { value: "User list" } }, { type: "text", permission: "user.admin", props: { value: "Admin" } }] } }]
};

describe("createMicroAppRenderer", () => {
  it("renders the same validated schema contract in Vue", async () => {
    const Renderer = createMicroAppRenderer({ schema, routePath: "/users", registry });
    expect(await renderToString(createSSRApp(Renderer))).toBe("<section><span>User list</span></section>");
  });

  it("honors host-provided permissions", async () => {
    const Renderer = createMicroAppRenderer({ schema, routePath: "/users", registry, hasPermission: () => true });
    expect(await renderToString(createSSRApp(Renderer))).toContain("Admin");
  });

  it("rejects invalid schemas before rendering", () => {
    expect(() => createMicroAppRenderer({ schema: { id: "bad" }, routePath: "/", registry })).toThrow("Invalid MicroApp schema");
  });
});

describe("component prop contracts", () => {
  const guarded = new ComponentRegistry<Component>()
    .register({ type: "link", component: defineComponent({ props: { href: String }, setup: (props) => () => h("a", { href: props.href }, "link") }), urlProps: ["href"] });

  const schema = (href: string) => ({
    schemaVersion: "1.0.0", id: "users", version: "1.0.0",
    routes: [{ path: "/users", root: { type: "link", props: { href } } }]
  });

  it("screens a URL-bearing prop before the component receives it", async () => {
    const Renderer = createMicroAppRenderer({ schema: schema("javascript:alert(1)"), routePath: "/users", registry: guarded, hasPermission: () => true });
    await expect(renderToString(createSSRApp(Renderer))).rejects.toThrow('uses disallowed protocol "javascript:"');
  });

  it("renders a node whose props satisfy the contract", async () => {
    const Renderer = createMicroAppRenderer({ schema: schema("https://example.com/docs"), routePath: "/users", registry: guarded, hasPermission: () => true });
    await expect(renderToString(createSSRApp(Renderer))).resolves.toContain('href="https://example.com/docs"');
  });
});

describe("operational contracts", () => {
  const exploding = new ComponentRegistry<Component>()
    .register({ type: "stack", component: defineComponent({ setup: (_, { slots }) => () => h("section", slots.default?.()) }) })
    .register({ type: "boom", component: defineComponent({ setup: () => () => { throw new Error("component exploded"); } }) })
    .register({ type: "heading", component: defineComponent({ props: { text: String }, setup: (props) => () => h("h1", props.text) }) });

  const schema = (root: unknown) => ({
    schemaVersion: "1.0.0", id: "users", version: "3.2.1",
    routes: [{ path: "/users", root }]
  });

  it("keys render telemetry to the schema identity", async () => {
    const events: Array<Record<string, unknown>> = [];
    const Renderer = createMicroAppRenderer({
      schema: schema({ type: "heading", id: "title", props: { text: "Users" } }),
      routePath: "/users", registry: exploding, hasPermission: () => true,
      lifecycle: { emit: (event, context) => events.push({ event, ...context }) }
    });
    await renderToString(createSSRApp(Renderer));
    expect(events[0]).toMatchObject({ event: "beforeRender", schemaId: "users", schemaVersion: "3.2.1" });
  });

  it("resolves message keys so one schema serves every locale", async () => {
    const Renderer = createMicroAppRenderer({
      schema: schema({ type: "heading", id: "title", props: { textKey: "users.title" } }),
      routePath: "/users", registry: exploding, hasPermission: () => true,
      translate: (key) => ({ "users.title": "Bestellungen" })[key] ?? key
    });
    await expect(renderToString(createSSRApp(Renderer))).resolves.toContain("Bestellungen");
  });

  it("keeps the page alive when a node throws during server rendering", async () => {
    const Renderer = createMicroAppRenderer({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }, { type: "heading", id: "ok", props: { text: "Survived" } }] }),
      routePath: "/users", registry: exploding, hasPermission: () => true
    });
    // Server rendering is a single pass: the throw is contained and the rest of the tree still
    // renders, but the fallback markup only appears on a client re-render. See boundary.test.ts.
    const html = await renderToString(createSSRApp(Renderer));
    expect(html).toContain("Survived");
  });
});
