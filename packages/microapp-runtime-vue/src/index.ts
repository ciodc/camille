import { defineComponent, h, onErrorCaptured, ref, type Component, type VNodeChild } from "vue";
import type { ComponentRegistry } from "@camille/component-registry";
import { assertMicroAppSchema, type ComponentSchema, type MicroAppSchema } from "@camille/schema-core";

export type VueLifecycleEvent = "beforeRender" | "afterRender" | "renderError";

/** Matches the React renderer: schema identity is what separates a schema publish from a code deploy. */
export interface VueRuntimeLifecycle {
  emit(event: VueLifecycleEvent, context: { appId?: string; schemaId?: string; schemaVersion?: string; nodeId?: string; routePath: string; error?: unknown }): void;
}

export type VueMessageResolver = (key: string) => string;
export interface VueNodeFallbackContext { nodeId: string; type: string; error: unknown; retry: () => void }

export interface VueRendererOptions {
  schema: unknown;
  routePath: string;
  registry: ComponentRegistry<Component>;
  hasPermission?: (permission: string) => boolean;
  lifecycle?: VueRuntimeLifecycle;
  translate?: VueMessageResolver;
  nodeFallback?: (context: VueNodeFallbackContext) => VNodeChild;
}

interface VueRenderContext {
  registry: ComponentRegistry<Component>;
  hasPermission: (permission: string) => boolean;
  translate?: VueMessageResolver;
  nodeFallback?: (context: VueNodeFallbackContext) => VNodeChild;
  onNodeError: (nodeId: string, error: unknown) => void;
}

/** Resolves `*Key` props through the message resolver, matching the React renderer. */
function localizeProps(props: Readonly<Record<string, unknown>>, translate: VueMessageResolver | undefined): Record<string, unknown> {
  if (!translate) return { ...props };
  const resolved: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    if (name.endsWith("Key") && typeof value === "string") resolved[name.slice(0, -3)] = translate(value);
    else resolved[name] = value;
  }
  return resolved;
}

/**
 * Wraps one node so a throw below it degrades to a fallback rather than tearing down the tree.
 * `onErrorCaptured` returning false stops propagation, which is Vue's equivalent of a React
 * error boundary.
 */
function boundary(nodeId: string, type: string, context: VueRenderContext, child: () => VNodeChild): VNodeChild {
  const Boundary = defineComponent({
    name: "CamilleNodeBoundary",
    setup() {
      const failure = ref<unknown>();
      onErrorCaptured((error) => { failure.value = error; context.onNodeError(nodeId, error); return false; });
      const retry = () => { failure.value = undefined; };
      return () => {
        if (failure.value === undefined) return child();
        if (context.nodeFallback) return context.nodeFallback({ nodeId, type, error: failure.value, retry });
        return h("div", { role: "alert", "data-failed-node": nodeId }, `${type} could not be displayed`);
      };
    }
  });
  return h(Boundary, { key: nodeId });
}

function renderNode(node: ComponentSchema, context: VueRenderContext, key: string): VNodeChild {
  if (node.permission && !context.hasPermission(node.permission)) return null;
  const component = context.registry.resolve(node.type);
  // Second validation phase, matching the React renderer: props are checked against the
  // component's own contract, and URL-bearing props are screened, before the component sees them.
  // Localize before validating, matching the React renderer: a `hrefKey` resolves to an `href`, and
  // validating first would let that href reach the component without protocol screening.
  const props = context.registry.validateProps(node.type, localizeProps(node.props ?? {}, context.translate));
  return boundary(key, node.type, context, () => {
    const children = node.children?.map((child, index) => renderNode(child, context, child.id ?? `${key}.${index}`)).filter((child) => child !== null);
    return h(component, props, children ? { default: () => children } : undefined);
  });
}

export function createMicroAppRenderer({ schema, routePath, registry, hasPermission = () => false, lifecycle, translate, nodeFallback }: VueRendererOptions): Component {
  let app: MicroAppSchema;
  try {
    assertMicroAppSchema(schema);
    app = schema;
    const route = app.routes.find((candidate) => candidate.path === routePath);
    if (!route) throw new Error(`Route "${routePath}" is not declared by MicroApp "${app.id}"`);
    return defineComponent({
      name: "CamilleMicroAppRenderer",
      setup() {
        const identity = { appId: app.id, schemaId: app.id, schemaVersion: app.version, routePath };
        return () => {
          lifecycle?.emit("beforeRender", identity);
          if (route.requiredPermissions?.some((permission) => !hasPermission(permission))) return null;
          const tree = renderNode(route.root, {
            registry,
            hasPermission,
            translate,
            nodeFallback,
            onNodeError: (nodeId, error) => lifecycle?.emit("renderError", { ...identity, nodeId, error })
          }, route.root.id ?? "root");
          lifecycle?.emit("afterRender", identity);
          return tree;
        };
      }
    });
  } catch (error) {
    const id = typeof schema === "object" && schema && "id" in schema ? String(schema.id) : undefined;
    const version = typeof schema === "object" && schema && "version" in schema ? String(schema.version) : undefined;
    lifecycle?.emit("renderError", { appId: id, schemaId: id, schemaVersion: version, routePath, error });
    throw error;
  }
}

export type { ComponentSchema, MicroAppSchema } from "@camille/schema-core";
