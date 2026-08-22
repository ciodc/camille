import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import type { CamilleDevApplication } from "../project.js";

export const CACHE_FORMAT_VERSION = 1;
const sourceExcluded = new Set(["node_modules", "dist", ".git", ".camille"]);
const dependencyExcluded = new Set(["node_modules", ".git", ".camille"]);

type PackageJson = {
  name?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
type FingerprintInput = { label: string; absolute: string };

const collect = async (root: string, excluded: ReadonlySet<string>, current = root): Promise<string[]> => {
  const entries = await readdir(current, { withFileTypes: true }); const files: string[] = [];
  for (const entry of entries) {
    if (excluded.has(entry.name) || (current.endsWith(`${path.sep}public`) && entry.name === "camille.manifest.json")) continue;
    const candidate = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...await collect(root, excluded, candidate)); else if (entry.isFile()) files.push(path.relative(root, candidate));
  }
  return files;
};

const readPackage = async (directory: string): Promise<PackageJson | undefined> => {
  try { return JSON.parse(await readFile(path.join(directory, "package.json"), "utf8")) as PackageJson; } catch { return undefined; }
};

const dependencyNames = (manifest: PackageJson, includeDevelopment: boolean): string[] => [...new Set([
  ...Object.keys(manifest.dependencies ?? {}),
  ...Object.keys(manifest.optionalDependencies ?? {}),
  ...Object.keys(manifest.peerDependencies ?? {}),
  ...(includeDevelopment ? Object.keys(manifest.devDependencies ?? {}) : []),
])];

const resolveLocalDependency = async (projectRoot: string, packageRoot: string, name: string): Promise<string | undefined> => {
  for (const candidate of [path.join(packageRoot, "node_modules", name), path.join(projectRoot, "node_modules", name)]) {
    try {
      const resolved = await realpath(candidate);
      const installedRoot = path.resolve(projectRoot, "node_modules");
      if (!resolved.startsWith(`${installedRoot}${path.sep}`)) return resolved;
    } catch { /* dependency is not installed at this level */ }
  }
  return undefined;
};

const collectLocalDependencies = async (projectRoot: string, appRoot: string): Promise<Array<{ name: string; root: string }>> => {
  const applicationManifest = await readPackage(appRoot); if (!applicationManifest) return [];
  const queue = dependencyNames(applicationManifest, true).map((name) => ({ name, from: appRoot }));
  const resolvedByRoot = new Map<string, string>();
  while (queue.length) {
    const next = queue.shift()!;
    const resolved = await resolveLocalDependency(projectRoot, next.from, next.name);
    if (!resolved || resolved === appRoot || resolvedByRoot.has(resolved)) continue;
    const manifest = await readPackage(resolved); if (!manifest) continue;
    resolvedByRoot.set(resolved, manifest.name ?? next.name);
    for (const name of dependencyNames(manifest, false)) queue.push({ name, from: resolved });
  }
  return [...resolvedByRoot].map(([root, name]) => ({ name, root })).sort((a, b) => a.name.localeCompare(b.name));
};

export const fingerprintApplication = async (root: string, app: CamilleDevApplication): Promise<{ digest: string; inputs: string[] }> => {
  const appRoot = path.join(root, app.source);
  const inputs: FingerprintInput[] = (await collect(appRoot, sourceExcluded)).map((relative) => ({ label: `app/${relative.replaceAll(path.sep, "/")}`, absolute: path.join(appRoot, relative) }));
  inputs.push({ label: "project/pnpm-lock.yaml", absolute: path.join(root, "pnpm-lock.yaml") });
  for (const relative of app.fingerprintFiles) {
    const absolute = path.resolve(root, relative);
    if (!absolute.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error(`${app.id}: fingerprint file escapes the project root`);
    inputs.push({ label: `project/${relative.replaceAll(path.sep, "/")}`, absolute });
  }
  for (const dependency of await collectLocalDependencies(root, appRoot)) {
    for (const relative of await collect(dependency.root, dependencyExcluded)) inputs.push({ label: `dependency/${dependency.name}/${relative.replaceAll(path.sep, "/")}`, absolute: path.join(dependency.root, relative) });
  }
  inputs.sort((a, b) => a.label.localeCompare(b.label));
  const hash = createHash("sha256"); hash.update(`camille-dev-cache:${CACHE_FORMAT_VERSION}\0build-script\0${app.buildScript}\0`);
  for (const name of [...app.fingerprintEnvironment].sort()) hash.update(`environment/${name}\0${process.env[name] ?? ""}\0`);
  for (const input of inputs) { hash.update(input.label); hash.update("\0"); hash.update(await readFile(input.absolute)); hash.update("\0"); }
  return { digest: hash.digest("hex"), inputs: inputs.map(({ label }) => label) };
};
