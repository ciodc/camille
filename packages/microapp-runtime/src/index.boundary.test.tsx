// @vitest-environment happy-dom
import { createElement, act, type ComponentType } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComponentRegistry } from "@camille/component-registry";
import { MicroAppRenderer } from "./index.js";

// Error boundaries only run during client rendering. renderToStaticMarkup propagates the throw
// instead, so containment has to be exercised against a real root.
const registry = new ComponentRegistry<ComponentType<Record<string, unknown>>>()
  .register({ type: "stack", component: ({ children }) => createElement("section", null, children) })
  .register({ type: "boom", component: () => { throw new Error("component exploded"); } })
  .register({ type: "heading", component: ({ text }) => createElement("h1", null, text as string) });

const schema = (root: unknown) => ({
  schemaVersion: "1.0.0", id: "users", version: "3.2.1",
  routes: [{ path: "/users", root }]
});

let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  // React reports every caught boundary error on console.error; the assertions are the signal here.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  container.remove();
  vi.restoreAllMocks();
});

async function render(props: Record<string, unknown>): Promise<string> {
  const root = createRoot(container);
  await act(async () => { root.render(createElement(MicroAppRenderer, props as never)); });
  return container.innerHTML;
}

describe("per-node error boundaries", () => {
  it("contains a failing node instead of losing the page", async () => {
    const html = await render({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }, { type: "heading", id: "ok", props: { text: "Survived" } }] }),
      routePath: "/users", registry, hasPermission: () => true
    });
    expect(html).toContain("Survived");
    expect(html).toContain('data-failed-node="bad"');
  });

  it("lets the host render its own fallback for a failed node", async () => {
    const html = await render({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }] }),
      routePath: "/users", registry, hasPermission: () => true,
      nodeFallback: ({ nodeId, type }: { nodeId: string; type: string }) => createElement("p", null, `host fallback for ${type}#${nodeId}`)
    });
    expect(html).toContain("host fallback for boom#bad");
  });

  it("reports the failing node with the schema identity", async () => {
    const events: Array<Record<string, unknown>> = [];
    await render({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }] }),
      routePath: "/users", registry, hasPermission: () => true,
      lifecycle: { emit: (event: string, context: Record<string, unknown>) => events.push({ event, ...context }) }
    });
    expect(events.find((entry) => entry.event === "renderError")).toMatchObject({
      nodeId: "bad", schemaId: "users", schemaVersion: "3.2.1"
    });
  });

  it("resolves message keys so one schema serves every locale", async () => {
    const html = await render({
      schema: schema({ type: "heading", id: "title", props: { textKey: "users.title" } }),
      routePath: "/users", registry, hasPermission: () => true,
      translate: (key: string) => ({ "users.title": "Bestellungen" })[key] ?? key
    });
    expect(html).toContain("Bestellungen");
  });

  it("leaves props alone when the host supplies no resolver", async () => {
    const html = await render({
      schema: schema({ type: "heading", id: "title", props: { text: "Users" } }),
      routePath: "/users", registry, hasPermission: () => true
    });
    expect(html).toContain("Users");
  });
});

describe("localization and URL screening", () => {
  const guarded = new ComponentRegistry<ComponentType<Record<string, unknown>>>()
    .register({ type: "link", component: ({ href }) => createElement("a", { href: href as string }, "link"), urlProps: ["href"] });

  it("screens a URL that localization produces from a message key", async () => {
    const root = createRoot(container);
    let caught: unknown;
    try {
      await act(async () => {
        root.render(createElement(MicroAppRenderer, {
          schema: { schemaVersion: "1.0.0", id: "users", version: "1.0.0", routes: [{ path: "/users", root: { type: "link", id: "l", props: { hrefKey: "docs.url" } } }] },
          routePath: "/users", registry: guarded, hasPermission: () => true,
          // Validating before localization would let this reach the component unscreened.
          translate: () => "javascript:alert(1)"
        } as never));
      });
    } catch (error) { caught = error; }
    expect(String(caught ?? container.innerHTML)).toMatch(/disallowed protocol|could not be displayed/);
  });

  it("still renders a safe localized URL", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(createElement(MicroAppRenderer, {
        schema: { schemaVersion: "1.0.0", id: "users", version: "1.0.0", routes: [{ path: "/users", root: { type: "link", id: "l", props: { hrefKey: "docs.url" } } }] },
        routePath: "/users", registry: guarded, hasPermission: () => true,
        translate: () => "https://example.com/docs"
      } as never));
    });
    expect(container.innerHTML).toContain('href="https://example.com/docs"');
  });
});
