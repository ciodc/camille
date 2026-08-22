import { createHash } from "node:crypto";
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { init, parse } from "es-module-lexer";
import type { IntegrityMetadata } from "@camille/schema-core";

export interface BuiltModuleIntegrityGraph {
  entry: Buffer;
  modules: Record<string, IntegrityMetadata>;
}

const digest = (bytes: Buffer): IntegrityMetadata => ({ algorithm: "sha384", digest: createHash("sha384").update(bytes).digest("base64") });

function inside(root: string, target: string): string {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(root, target);
  const relative = path.relative(resolvedRoot, resolved);
  if (relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))) return resolved;
  throw new Error(`Module graph import escapes the build output: ${target}`);
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function relativeSpecifier(entry: string, module: string): string {
  const relative = path.relative(path.dirname(entry), module).split(path.sep).join("/");
  return relative.startsWith(".") ? relative : `./${relative}`;
}

async function importsOf(bytes: Buffer, file: string): Promise<string[]> {
  await init;
  let records: ReturnType<typeof parse>[0];
  try { [records] = parse(bytes.toString("utf8")); }
  catch (error) { throw new Error(`Unable to parse production module ${file}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  const imports: string[] = [];
  for (const record of records) {
    if (record.d === -2) continue;
    if (record.n === undefined) {
      if (record.d >= 0) throw new Error(`Production module ${file} contains a computed dynamic import`);
      continue;
    }
    const specifier = record.n;
    if (!specifier.startsWith("./") && !specifier.startsWith("../")) throw new Error(`Production module ${file} uses unsupported import specifier "${specifier}"`);
    if (/[?#]/.test(specifier)) throw new Error(`Production module ${file} uses an import query or fragment that cannot be mapped to an immutable artifact: ${specifier}`);
    imports.push(specifier);
  }
  return imports;
}

/** Walks the closed ESM graph rooted at a built entry and hashes every executable artifact. */
export async function buildModuleIntegrityGraph(dist: string, entryName: string): Promise<BuiltModuleIntegrityGraph> {
  if (!entryName || path.isAbsolute(entryName)) throw new Error("Module entry must be a relative build artifact path");
  const canonicalDist = await realpath(dist);
  const entry = inside(dist, entryName);
  const pending = [entry];
  const visited = new Map<string, Buffer>();
  while (pending.length > 0) {
    const file = pending.shift()!;
    if (visited.has(file)) continue;
    let bytes: Buffer;
    try {
      const canonicalFile = await realpath(file);
      if (!isInside(canonicalDist, canonicalFile)) throw new Error(`Module graph symbolic link escapes the build output: ${path.relative(dist, file)}`);
      bytes = await readFile(file);
    }
    catch (error) { throw new Error(`Unable to read production module ${path.relative(dist, file)}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
    visited.set(file, bytes);
    for (const specifier of await importsOf(bytes, file)) {
      const dependency = inside(dist, path.resolve(path.dirname(file), specifier));
      if (!/\.(?:m?js|cjs)$/.test(dependency)) throw new Error(`Production module import is not JavaScript: ${specifier}`);
      if (!visited.has(dependency)) pending.push(dependency);
    }
  }
  const entryBytes = visited.get(entry)!;
  const modules: Record<string, IntegrityMetadata> = {};
  for (const [file, bytes] of visited) if (file !== entry) modules[relativeSpecifier(entry, file)] = digest(bytes);
  return { entry: entryBytes, modules };
}
