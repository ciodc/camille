import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { validateIntegratedManifest } from "@camille/schema-core";
import { buildModuleIntegrityGraph } from "./module-graph.js";

type Application = { id: string; source: string; stage?: number; enabled: boolean; routePrefix: string; remoteName?: string; artifactName: string; isolation?: string; cachePolicy?: string };
type Catalog = { catalogVersion: string; applications: Application[] };
type BuildConfig = { assetOrigin: string; catalogOutputDirectory?: string; host: { id: string; buildScript: string; buildDependencies?: boolean }; remoteBuildScript?: string; prerequisites?: Array<{ filter: string; script: string }> };
export type ProductionTarget = { kind: "app"; id: string } | { kind: "host" };

const sha384 = (value: Buffer) => createHash("sha384").update(value).digest("base64");
const readJson = async <T>(file: string) => JSON.parse(await readFile(file, "utf8")) as T;
const inside = (root: string, target: string) => { const resolved = path.resolve(root, target); if (!resolved.startsWith(`${path.resolve(root)}${path.sep}`)) throw new Error(`Path escapes project root: ${target}`); return resolved; };
const isSafeApplicationId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);
const run = (root: string, args: string[]) => new Promise<void>((resolve, reject) => {
  const child = spawn("pnpm", args, { cwd: root, stdio: "inherit", env: process.env });
  child.once("error", reject); child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`pnpm ${args.join(" ")} exited with ${code}`)));
});

export async function loadProductionBuild(root: string): Promise<{ catalog: Catalog; config: BuildConfig }> {
  const [catalog, config] = await Promise.all([readJson<Catalog>(path.join(root, "config/camille-apps.json")), readJson<BuildConfig>(path.join(root, "config/camille-build.json"))]);
  if (!config.host?.id || !config.host.buildScript) throw new Error("config/camille-build.json requires host.id and host.buildScript");
  if (!config.assetOrigin || new URL(config.assetOrigin).protocol !== "https:") throw new Error("config/camille-build.json requires an HTTPS assetOrigin");
  if (!Array.isArray(catalog.applications) || !catalog.applications.length) throw new Error("Production catalog must contain applications");
  for (const app of catalog.applications.filter((item) => item.enabled)) {
    if (!app.id || !app.source || !app.artifactName || !app.routePrefix) throw new Error("Enabled production application is missing required metadata");
    if (!isSafeApplicationId(app.id)) throw new Error(`Invalid application id: ${String(app.id)}`);
    inside(root, app.source);
  }
  return { catalog, config };
}

export async function buildProductionRemotes(root: string): Promise<void> {
  const { catalog, config } = await loadProductionBuild(root);
  for (const prerequisite of config.prerequisites ?? []) await run(root, ["--filter", prerequisite.filter, prerequisite.script]);
  const script = config.remoteBuildScript ?? "build:camille";
  for (const app of catalog.applications.filter((item) => item.enabled)) await run(root, ["--filter", app.id, script]);
}

export async function buildProductionTarget(root: string, target: ProductionTarget): Promise<void> {
  const { catalog, config } = await loadProductionBuild(root);
  if (target.kind === "host") {
    await run(root, ["--filter", config.host.id, config.host.buildScript]);
    return;
  }

  const application = catalog.applications.find((item) => item.id === target.id && item.enabled);
  if (!application) throw new Error(`Production application is not enabled: ${target.id}`);
  for (const prerequisite of config.prerequisites ?? []) await run(root, ["--filter", prerequisite.filter, prerequisite.script]);
  await run(root, ["--filter", application.id, config.remoteBuildScript ?? "build:camille"]);
}

const assetUrl = (assetOrigin: string, artifactName: string, file: string) => `${assetOrigin.replace(/\/$/, "")}/${artifactName}/${file}`;
const outputPath = (root: string, configured: string | undefined, requested: string | undefined) => {
  if (requested) return path.resolve(root, requested);
  return inside(root, configured ?? "dist/camille-page-config");
};

/**
 * The manifest a sub-app keeps in its own repository. It is a partial integrated manifest: the
 * production catalog fills in absolute URLs, integrity digests, origins and isolation before the
 * result is validated against the canonical schema.
 */
export interface SourceManifest extends Record<string, unknown> {
  entry?: string;
  entryType?: "module" | "html";
  federation?: { remoteEntry?: string; remoteName?: string; exposedModule?: string; remoteType?: string; shareScope?: string; moduleIntegrity?: unknown };
  routes?: Array<{ path?: string; title?: string; permission?: string; redirectTo?: string }>;
  routing?: { mode?: string; basePath?: string; sync?: string; deepLink?: boolean };
}

export async function generateProductionCatalog(root: string, outputDirectory?: string): Promise<number> {
  const { catalog, config } = await loadProductionBuild(root);
  const destination = outputPath(root, config.catalogOutputDirectory, outputDirectory);
  const enabled = catalog.applications.filter((item) => item.enabled);
  const manifests: Array<{ id: string; manifest: Record<string, unknown> }> = [];
  for (const app of enabled) {
    const source = inside(root, app.source);
    const metadata = await readJson<SourceManifest>(path.join(source, "camille.manifest.json"));
    const dist = path.join(source, "dist");
    const permissions = [...new Set((metadata.routes ?? []).map((route: { permission?: string }) => route.permission).filter(Boolean))];
    const { integrity: _sourceIntegrity, moduleIntegrity: _sourceModuleIntegrity, ...sourceMetadata } = metadata;
    const common = { ...sourceMetadata, id: app.id, permissions, allowedOrigins: [new URL(config.assetOrigin).origin], isolation: { mode: app.isolation ?? "light-dom" }, routing: { ...metadata.routing, basePath: app.routePrefix }, cachePolicy: app.cachePolicy ?? "unmount" };
    let manifest: Record<string, unknown>;
    if (metadata.entryType === "module") {
      if (typeof metadata.entry !== "string" || !metadata.entry) throw new Error(`${app.id}: module camille.manifest.json requires a relative entry`);
      const graph = await buildModuleIntegrityGraph(dist, metadata.entry);
      const { federation: _sourceFederation, ...moduleCommon } = common;
      manifest = { ...moduleCommon, entry: assetUrl(config.assetOrigin, app.artifactName, metadata.entry.split(path.sep).join("/")), integrity: { algorithm: "sha384", digest: sha384(graph.entry) }, ...(Object.keys(graph.modules).length > 0 ? { moduleIntegrity: graph.modules } : {}) };
    } else {
      const remoteEntryName = metadata.federation?.remoteEntry;
      if (typeof remoteEntryName !== "string" || !remoteEntryName) throw new Error(`${app.id}: camille.manifest.json requires federation.remoteEntry`);
      if (!app.remoteName) throw new Error(`${app.id}: HTML federation applications require remoteName in config/camille-apps.json`);
      const [html, remoteGraph] = await Promise.all([
        readFile(path.join(dist, "index.html")),
        metadata.federation?.remoteType === "module" ? buildModuleIntegrityGraph(dist, remoteEntryName) : undefined
      ]);
      const remoteEntry = remoteGraph?.entry ?? await readFile(inside(dist, remoteEntryName));
      const { moduleIntegrity: _sourceFederationModuleIntegrity, ...sourceFederation } = metadata.federation!;
      manifest = { ...common, entry: assetUrl(config.assetOrigin, app.artifactName, "index.html"), federation: { ...sourceFederation, remoteName: app.remoteName, remoteEntry: assetUrl(config.assetOrigin, app.artifactName, remoteEntryName), integrity: { algorithm: "sha384", digest: sha384(remoteEntry) }, ...(remoteGraph && Object.keys(remoteGraph.modules).length > 0 ? { moduleIntegrity: remoteGraph.modules } : {}) }, integrity: { algorithm: "sha384", digest: sha384(html) } };
    }
    const validation = validateIntegratedManifest(manifest);
    if (!validation.ok) throw new Error(`${app.id}: generated production manifest is invalid: ${validation.errors.map((error) => error.path).join(", ")}`);
    manifests.push({ id: app.id, manifest });
  }
  await mkdir(path.join(destination, "manifests"), { recursive: true });
  await Promise.all(manifests.map(({ id, manifest }) => writeFile(inside(destination, path.join("manifests", `${id}.json`)), `${JSON.stringify(manifest, null, 2)}\n`)));
  await writeFile(path.join(destination, "catalog.json"), `${JSON.stringify({ catalogVersion: catalog.catalogVersion, applications: enabled.map(({ id, stage, enabled: active, routePrefix }) => ({ id, stage, enabled: active, routePrefix, manifest: `/manifests/${id}.json` })) }, null, 2)}\n`);
  return manifests.length;
}

export const prepareProductionRemotes = generateProductionCatalog;

export async function checkProductionRemotes(root: string): Promise<number> {
  const { catalog } = await loadProductionBuild(root);
  const enabled = catalog.applications.filter((item) => item.enabled);
  for (const app of enabled) {
    const source = inside(root, app.source);
    const metadata = await readJson<SourceManifest>(path.join(source, "camille.manifest.json"));
    if (metadata.entryType === "module") {
      if (typeof metadata.entry !== "string" || !metadata.entry) throw new Error(`${app.id}: module camille.manifest.json requires a relative entry`);
      await buildModuleIntegrityGraph(path.join(source, "dist"), metadata.entry);
      continue;
    }
    if (!app.remoteName) throw new Error(`${app.id}: HTML federation applications require remoteName in config/camille-apps.json`);
    if (typeof metadata.federation?.remoteEntry !== "string" || !metadata.federation.remoteEntry) throw new Error(`${app.id}: camille.manifest.json requires federation.remoteEntry`);
    const dist = path.join(source, "dist");
    const remoteEntry = metadata.federation.remoteType === "module"
      ? (await buildModuleIntegrityGraph(dist, metadata.federation.remoteEntry)).entry.toString("utf8")
      : await readFile(inside(dist, metadata.federation.remoteEntry), "utf8");
    if (remoteEntry.includes("__WEBPACK_EXTERNAL_MODULE_")) throw new Error(`${app.id}: remoteEntry contains an unresolved Webpack external`);
  }
  return enabled.length;
}

export async function buildProduction(root: string): Promise<void> {
  const { config } = await loadProductionBuild(root);
  if (config.host.buildDependencies) await run(root, ["--filter", `${config.host.id}^...`, "build"]);
  await buildProductionRemotes(root);
  await generateProductionCatalog(root);
  await run(root, ["--filter", config.host.id, config.host.buildScript]);
}
