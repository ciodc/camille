import type { MicroAppSchema, ValidationIssue } from "./types.js";

/**
 * Resolves the symbolic references in a schema against what a host has actually registered.
 *
 * Component types, data-source names and permissions are symbols the runtime looks up in a host
 * registry. JSON Schema cannot check that any of them exist, so a schema can validate perfectly and
 * still throw `Unknown component type` in front of a user. Linking moves that entire class of
 * failure from render time to build time.
 */
export interface HostRegistry {
  /** Component types the host has registered. */
  components: readonly string[];
  /** Data-source names the host can execute. */
  dataSources: readonly string[];
  /** Permissions the host's identity source can issue. */
  permissions?: readonly string[];
}

export interface LinkOptions {
  /**
   * Report permissions that the host does not list. Off by default because permission sets are
   * often issued by an external identity provider that the build cannot enumerate.
   */
  strictPermissions?: boolean;
}

/** Levenshtein distance, bounded early — only ever run against a registry-sized list. */
function distance(left: string, right: string): number {
  if (left === right) return 0;
  const previous = Array.from({ length: right.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = previous[0]!;
    previous[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const next = previous[j]!;
      previous[j] = Math.min(previous[j]! + 1, previous[j - 1]! + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = next;
    }
  }
  return previous[right.length]!;
}

/** The closest registered name, when one is close enough to be worth suggesting. */
function suggest(name: string, candidates: readonly string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const value = distance(name.toLowerCase(), candidate.toLowerCase());
    if (value < bestDistance) { bestDistance = value; best = candidate; }
  }
  const threshold = Math.max(2, Math.floor(name.length / 3));
  return best !== undefined && bestDistance <= threshold ? best : undefined;
}

interface ComponentNode {
  type: string;
  id?: string;
  permission?: string;
  children?: ComponentNode[];
  dataSource?: { name: string };
}

/**
 * Returns one issue per unresolved symbol. An empty array means every symbol in the schema resolves
 * against the registry, so the schema can render without an unknown-symbol failure.
 */
export function linkSchema(schema: MicroAppSchema, registry: HostRegistry, options: LinkOptions = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const components = new Set(registry.components);
  const dataSources = new Set(registry.dataSources);
  const permissions = new Set(registry.permissions ?? []);

  const unresolved = (path: string, kind: string, name: string, known: readonly string[], keyword: string) => {
    const hint = suggest(name, known);
    issues.push({
      path,
      keyword,
      message: `${kind} "${name}" is not registered by the host${hint ? `. Did you mean "${hint}"?` : ""}`
    });
  };

  const walk = (node: ComponentNode, path: string): void => {
    if (!components.has(node.type)) unresolved(`${path}/type`, "Component type", node.type, registry.components, "unknownComponent");
    if (node.dataSource && !dataSources.has(node.dataSource.name)) {
      unresolved(`${path}/dataSource/name`, "Data source", node.dataSource.name, registry.dataSources, "unknownDataSource");
    }
    if (node.permission && options.strictPermissions && !permissions.has(node.permission)) {
      unresolved(`${path}/permission`, "Permission", node.permission, registry.permissions ?? [], "unknownPermission");
    }
    const children = node.children ?? [];
    for (let index = 0; index < children.length; index++) walk(children[index]!, `${path}/children/${index}`);
  };

  for (let index = 0; index < schema.routes.length; index++) {
    const route = schema.routes[index]!;
    walk(route.root as ComponentNode, `/routes/${index}/root`);
    if (options.strictPermissions) {
      const required = (route as { requiredPermissions?: string[] }).requiredPermissions ?? [];
      for (let position = 0; position < required.length; position++) {
        const permission = required[position]!;
        if (!permissions.has(permission)) {
          unresolved(`/routes/${index}/requiredPermissions/${position}`, "Permission", permission, registry.permissions ?? [], "unknownPermission");
        }
      }
    }
  }

  return issues;
}

/** Raised by {@link assertLinkedSchema}. */
export class SchemaLinkError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(`Schema references ${issues.length} unregistered symbol(s): ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
    this.name = "SchemaLinkError";
  }
}

export function assertLinkedSchema(schema: MicroAppSchema, registry: HostRegistry, options?: LinkOptions): void {
  const issues = linkSchema(schema, registry, options);
  if (issues.length > 0) throw new SchemaLinkError(issues);
}
