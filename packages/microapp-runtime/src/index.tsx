import { Component, createElement, Fragment, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import type { ComponentRegistry } from "@camille/component-registry";
import { assertMicroAppSchema, type ComponentSchema, type MicroAppSchema } from "@camille/schema-core";

export type RuntimeComponent = ComponentType<Record<string, unknown>>;
export type LifecycleEvent = "beforeRender" | "afterRender" | "renderError";

/**
 * Telemetry context for a render.
 *
 * `schemaId` and `schemaVersion` are what let an operator tell a schema publish from a code deploy.
 * Those move on different timelines and through different approvals, so it is the first question
 * an incident asks; `nodeId` narrows a failure to the node that caused it.
 */
export interface RuntimeLifecycle {
  emit(event: LifecycleEvent, context: { appId?: string; schemaId?: string; schemaVersion?: string; nodeId?: string; routePath: string; error?: unknown }): void;
}

/** Resolves an i18n message key. Schemas carry keys, never literal strings, so one artifact serves every locale. */
export type MessageResolver = (key: string) => string;

export interface NodeFallbackContext { nodeId: string; type: string; error: Error; retry: () => void }

export interface MicroAppRendererProps {
  schema: unknown;
  routePath: string;
  registry: ComponentRegistry<RuntimeComponent>;
  hasPermission?: (permission: string) => boolean;
  lifecycle?: RuntimeLifecycle;
  /** Resolves `titleKey` and any `*Key` prop to a localized string. */
  translate?: MessageResolver;
  /**
   * Renders in place of a subtree that threw. Supplied by the host, so one bad node degrades to one
   * bad card instead of a blank page.
   */
  nodeFallback?: (context: NodeFallbackContext) => ReactNode;
}

interface NodeBoundaryProps {
  nodeId: string;
  type: string;
  onError: (nodeId: string, error: Error) => void;
  fallback?: (context: NodeFallbackContext) => ReactNode;
  children?: ReactNode;
}

/**
 * Contains a render failure to the subtree that caused it.
 *
 * One node throwing should degrade to one bad card, not a blank page. The boundary is keyed by node
 * id so the host's fallback can name what failed and the diagnostic points at a specific node.
 *
 * Client rendering only. React does not run error boundaries during `renderToStaticMarkup`, so a
 * throw there propagates; server rendering must catch through `renderToPipeableStream`'s `onError`
 * or the SSR fragment contract instead.
 */
class NodeBoundary extends Component<NodeBoundaryProps, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, _info: ErrorInfo): void { this.props.onError(this.props.nodeId, error); }
  private readonly retry = () => this.setState({ error: undefined });
  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback({ nodeId: this.props.nodeId, type: this.props.type, error, retry: this.retry });
    return createElement("div", { role: "alert", "data-failed-node": this.props.nodeId }, `${this.props.type} could not be displayed`);
  }
}

interface RenderContext {
  registry: ComponentRegistry<RuntimeComponent>;
  hasPermission: (permission: string) => boolean;
  translate?: MessageResolver;
  nodeFallback?: (context: NodeFallbackContext) => ReactNode;
  onNodeError: (nodeId: string, error: Error) => void;
}

/** Resolves `*Key` props through the message resolver, leaving every other prop untouched. */
function localizeProps(props: Readonly<Record<string, unknown>>, translate: MessageResolver | undefined): Record<string, unknown> {
  if (!translate) return { ...props };
  const resolved: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    if (name.endsWith("Key") && typeof value === "string") resolved[name.slice(0, -3)] = translate(value);
    else resolved[name] = value;
  }
  return resolved;
}

function renderNode(node: ComponentSchema, context: RenderContext, key: string): ReactNode {
  if (node.permission && !context.hasPermission(node.permission)) return null;
  const Component_ = context.registry.resolve(node.type);
  // Second validation phase: the envelope schema proved the node is well formed, this proves the
  // props are meaningful for the component about to receive them, and screens URL-bearing props.
  // Localize first: a schema can supply `hrefKey`, and validating before localization would screen
  // props that contain no URL yet and skip the `href` localization is about to create.
  const props = context.registry.validateProps(node.type, localizeProps(node.props ?? {}, context.translate));
  const children = node.children?.map((child, index) => renderNode(child, context, child.id ?? `${key}.${index}`));
  const element = createElement(Component_, { ...props, key }, children);
  return createElement(NodeBoundary, { key, nodeId: key, type: node.type, onError: context.onNodeError, fallback: context.nodeFallback }, element);
}

export function MicroAppRenderer({ schema, routePath, registry, hasPermission = () => false, lifecycle, translate, nodeFallback }: MicroAppRendererProps) {
  let app: MicroAppSchema;
  try {
    assertMicroAppSchema(schema);
    app = schema;
    // Every event carries the schema's identity: without it an error spike cannot be attributed to
    // a schema publish rather than a code deploy.
    const identity = { appId: app.id, schemaId: app.id, schemaVersion: app.version, routePath };
    lifecycle?.emit("beforeRender", identity);
    const route = app.routes.find((candidate) => candidate.path === routePath);
    if (!route) throw new Error(`Route "${routePath}" is not declared by MicroApp "${app.id}"`);
    if (route.requiredPermissions?.some((permission) => !hasPermission(permission))) return null;
    const tree = renderNode(route.root, {
      registry,
      hasPermission,
      translate,
      nodeFallback,
      onNodeError: (nodeId, error) => lifecycle?.emit("renderError", { ...identity, nodeId, error })
    }, route.root.id ?? "root");
    lifecycle?.emit("afterRender", identity);
    return createElement(Fragment, null, tree);
  } catch (error) {
    const id = typeof schema === "object" && schema && "id" in schema ? String(schema.id) : undefined;
    const version = typeof schema === "object" && schema && "version" in schema ? String(schema.version) : undefined;
    lifecycle?.emit("renderError", { appId: id, schemaId: id, schemaVersion: version, routePath, error });
    throw error;
  }
}
