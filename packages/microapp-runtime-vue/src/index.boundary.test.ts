// @vitest-environment happy-dom
import { createApp, defineComponent, h, nextTick, type Component } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ComponentRegistry } from "@camille/component-registry";
import { createMicroAppRenderer } from "./index.js";

// onErrorCaptured contains the throw during server rendering, but the fallback it swaps in only
// appears once the component re-renders — which needs a client mount.
const registry = new ComponentRegistry<Component>()
  .register({ type: "stack", component: defineComponent({ setup: (_, { slots }) => () => h("section", slots.default?.()) }) })
  .register({ type: "boom", component: defineComponent({ setup: () => () => { throw new Error("component exploded"); } }) })
  .register({ type: "heading", component: defineComponent({ props: { text: String }, setup: (props) => () => h("h1", props.text) }) });

const schema = (root: unknown) => ({
  schemaVersion: "1.0.0", id: "users", version: "3.2.1",
  routes: [{ path: "/users", root }]
});

let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => { container.remove(); vi.restoreAllMocks(); });

async function mount(options: Record<string, unknown>): Promise<string> {
  const app = createApp(createMicroAppRenderer(options as never));
  app.config.errorHandler = () => undefined;
  app.mount(container);
  // The boundary swaps in its fallback on the re-render Vue schedules after onErrorCaptured.
  await nextTick();
  await nextTick();
  return container.innerHTML;
}

describe("per-node error boundaries", () => {
  it("contains a failing node instead of losing the page", async () => {
    const html = await mount({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }, { type: "heading", id: "ok", props: { text: "Survived" } }] }),
      routePath: "/users", registry, hasPermission: () => true
    });
    expect(html).toContain("Survived");
    expect(html).toContain('data-failed-node="bad"');
  });

  it("lets the host render its own fallback and reports the failing node", async () => {
    const events: Array<Record<string, unknown>> = [];
    const html = await mount({
      schema: schema({ type: "stack", id: "root", children: [{ type: "boom", id: "bad" }] }),
      routePath: "/users", registry, hasPermission: () => true,
      nodeFallback: ({ nodeId, type }: { nodeId: string; type: string }) => h("p", `host fallback for ${type}#${nodeId}`),
      lifecycle: { emit: (event: string, context: Record<string, unknown>) => events.push({ event, ...context }) }
    });
    expect(html).toContain("host fallback for boom#bad");
    expect(events.find((entry) => entry.event === "renderError")).toMatchObject({ nodeId: "bad", schemaId: "users", schemaVersion: "3.2.1" });
  });
});
