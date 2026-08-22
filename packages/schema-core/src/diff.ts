import type { MicroAppSchema, ValidationIssue } from "./types.js";

/**
 * Classifies what changed between two versions of a schema.
 *
 * Schemas are edited by people who are not reading the runtime's compatibility rules, and a schema
 * publish reaches users faster than a code deploy. The tool has to hold that knowledge instead: a
 * breaking change must not be able to ride a patch channel.
 */
export type ChangeKind = "additive" | "behavioral" | "breaking";

export interface SchemaChange {
  kind: ChangeKind;
  path: string;
  message: string;
}

export interface SchemaDiff {
  /** The most severe change present, or "additive" when nothing of note changed. */
  kind: ChangeKind;
  changes: readonly SchemaChange[];
  /** True when the diff may be published on a patch or minor channel. */
  compatible: boolean;
}

interface ComponentNode {
  type: string;
  id?: string;
  permission?: string;
  props?: Record<string, unknown>;
  children?: ComponentNode[];
  dataSource?: { name: string; params?: Record<string, unknown> };
}

interface RouteNode { path: string; title?: string; titleKey?: string; requiredPermissions?: string[]; root: ComponentNode }

const severity: Record<ChangeKind, number> = { additive: 0, behavioral: 1, breaking: 2 };

function indexNodes(root: ComponentNode, path: string, into: Map<string, { node: ComponentNode; path: string }>): void {
  // Identity is the node id when present, falling back to structural position.
  const key = root.id ?? path;
  into.set(key, { node: root, path });
  const children = root.children ?? [];
  for (let index = 0; index < children.length; index++) indexNodes(children[index]!, `${path}/children/${index}`, into);
}

function diffNodes(previous: ComponentNode, next: ComponentNode, path: string, changes: SchemaChange[]): void {
  if (previous.type !== next.type) {
    changes.push({ kind: "breaking", path: `${path}/type`, message: `component type changed from "${previous.type}" to "${next.type}"` });
  }
  if (previous.dataSource?.name !== next.dataSource?.name) {
    changes.push({
      kind: next.dataSource ? "behavioral" : "breaking",
      path: `${path}/dataSource`,
      message: previous.dataSource && !next.dataSource
        ? `data source "${previous.dataSource.name}" was removed`
        : `data source changed to "${next.dataSource?.name}"`
    });
  }
  if (previous.permission !== next.permission) {
    // Adding a gate hides a node from subjects who could see it before.
    changes.push({
      kind: next.permission && !previous.permission ? "breaking" : "behavioral",
      path: `${path}/permission`,
      message: `permission changed from ${previous.permission ?? "none"} to ${next.permission ?? "none"}`
    });
  }
  const previousProps = previous.props ?? {};
  const nextProps = next.props ?? {};
  for (const key of Object.keys(previousProps)) {
    if (!(key in nextProps)) changes.push({ kind: "breaking", path: `${path}/props/${key}`, message: `prop "${key}" was removed` });
    else if (JSON.stringify(previousProps[key]) !== JSON.stringify(nextProps[key])) {
      changes.push({ kind: "behavioral", path: `${path}/props/${key}`, message: `prop "${key}" changed value` });
    }
  }
  for (const key of Object.keys(nextProps)) {
    if (!(key in previousProps)) changes.push({ kind: "additive", path: `${path}/props/${key}`, message: `prop "${key}" was added` });
  }
}

export function diffSchemas(previous: MicroAppSchema, next: MicroAppSchema): SchemaDiff {
  const changes: SchemaChange[] = [];

  if (previous.schemaVersion !== next.schemaVersion) {
    changes.push({ kind: "breaking", path: "/schemaVersion", message: `wire version changed from ${previous.schemaVersion} to ${next.schemaVersion}` });
  }
  if (previous.id !== next.id) {
    changes.push({ kind: "breaking", path: "/id", message: `application id changed from "${previous.id}" to "${next.id}"` });
  }

  const previousRoutes = new Map((previous.routes as RouteNode[]).map((route) => [route.path, route]));
  const nextRoutes = new Map((next.routes as RouteNode[]).map((route) => [route.path, route]));

  for (const [path, route] of previousRoutes) {
    const updated = nextRoutes.get(path);
    if (!updated) {
      // A removed route breaks every deep link and bookmark pointing at it.
      changes.push({ kind: "breaking", path: `/routes/${path}`, message: `route "${path}" was removed` });
      continue;
    }
    const before = new Map<string, { node: ComponentNode; path: string }>();
    const after = new Map<string, { node: ComponentNode; path: string }>();
    indexNodes(route.root, `/routes/${path}/root`, before);
    indexNodes(updated.root, `/routes/${path}/root`, after);

    for (const [key, entry] of before) {
      const match = after.get(key);
      if (!match) { changes.push({ kind: "breaking", path: entry.path, message: `component "${key}" was removed` }); continue; }
      diffNodes(entry.node, match.node, entry.path, changes);
    }
    for (const [key, entry] of after) {
      if (!before.has(key)) changes.push({ kind: "additive", path: entry.path, message: `component "${key}" was added` });
    }

    const previousGates = new Set(route.requiredPermissions ?? []);
    for (const permission of updated.requiredPermissions ?? []) {
      if (!previousGates.has(permission)) {
        changes.push({ kind: "breaking", path: `/routes/${path}/requiredPermissions`, message: `route now requires "${permission}"` });
      }
    }
  }

  for (const path of nextRoutes.keys()) {
    if (!previousRoutes.has(path)) changes.push({ kind: "additive", path: `/routes/${path}`, message: `route "${path}" was added` });
  }

  const kind = changes.reduce<ChangeKind>((worst, change) => (severity[change.kind] > severity[worst] ? change.kind : worst), "additive");
  return { kind, changes, compatible: kind !== "breaking" };
}

/** Renders a diff as validation issues, for reuse in CLI and pipeline output. */
export function describeDiff(diff: SchemaDiff): ValidationIssue[] {
  return diff.changes.map((change) => ({ path: change.path, keyword: change.kind, message: change.message }));
}
