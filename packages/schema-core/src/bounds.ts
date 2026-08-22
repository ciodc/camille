import type { MicroAppSchema, ValidationIssue } from "./types.js";

/**
 * Structural limits JSON Schema cannot express.
 *
 * A component tree arrives as data and is rendered recursively, so an unbounded tree is a
 * renderer denial-of-service that ships without a deploy. Depth and node count are checked
 * after shape validation, before anything walks the tree.
 */
export interface SchemaBounds {
  maxDepth: number;
  maxNodes: number;
  maxBytes: number;
  /** Require every component to carry a stable, document-unique id. */
  requireNodeIds: boolean;
}

export const defaultSchemaBounds: SchemaBounds = Object.freeze({
  maxDepth: 32,
  maxNodes: 2000,
  maxBytes: 256 * 1024,
  requireNodeIds: false
});

interface ComponentNode { type: string; id?: string; children?: ComponentNode[] }

/**
 * Checks tree size, nesting depth and node identity.
 * Ids are what let render keys, telemetry and schema diffs refer to the same node across versions,
 * so duplicates are rejected even when ids are otherwise optional.
 */
export function checkSchemaBounds(schema: MicroAppSchema, bounds: Partial<SchemaBounds> = {}): ValidationIssue[] {
  const limits = { ...defaultSchemaBounds, ...bounds };
  const issues: ValidationIssue[] = [];
  const seen = new Map<string, string>();
  let nodes = 0;

  const walk = (node: ComponentNode, path: string, depth: number): void => {
    nodes += 1;
    if (depth > limits.maxDepth) {
      issues.push({ path, message: `component nesting exceeds the maximum depth of ${limits.maxDepth}`, keyword: "maxDepth" });
      return;
    }
    if (nodes > limits.maxNodes) return;
    if (node.id !== undefined) {
      const previous = seen.get(node.id);
      if (previous !== undefined) issues.push({ path: `${path}/id`, message: `duplicate component id "${node.id}", already used at ${previous}`, keyword: "uniqueId" });
      else seen.set(node.id, path);
    } else if (limits.requireNodeIds) {
      issues.push({ path: `${path}/id`, message: "component id is required", keyword: "required" });
    }
    const children = node.children ?? [];
    for (let index = 0; index < children.length; index++) walk(children[index]!, `${path}/children/${index}`, depth + 1);
  };

  for (let index = 0; index < schema.routes.length; index++) {
    walk(schema.routes[index]!.root as ComponentNode, `/routes/${index}/root`, 0);
  }

  if (nodes > limits.maxNodes) issues.push({ path: "/routes", message: `schema declares ${nodes} components, above the maximum of ${limits.maxNodes}`, keyword: "maxNodes" });

  const bytes = new TextEncoder().encode(JSON.stringify(schema)).byteLength;
  if (bytes > limits.maxBytes) issues.push({ path: "/", message: `schema is ${bytes} bytes, above the maximum of ${limits.maxBytes}`, keyword: "maxBytes" });

  return issues;
}
