import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CamilleDevApplication, CamilleDevProject } from "./project.js";

const readJson = async (file: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
const hostCatalogFile = (project: CamilleDevProject): string => path.join(project.root, project.host.source, project.host.publicDirectory, project.catalogPath.slice(1));
const relativeAsset = (value: unknown, fallback: string, label: string): string => {
  const relative = typeof value === "string" && value ? value.replace(/^\.\//, "") : fallback;
  if (relative.startsWith("/") || relative.split("/").includes("..")) throw new Error(`${label} must be a relative asset path`);
  return relative;
};
export const readDevelopmentRemoteEntry = async (project: CamilleDevProject, app: CamilleDevApplication): Promise<string> => {
  const source = await readJson(path.join(project.root, app.source, "camille.manifest.json"));
  if (source.entryType === "module") return relativeAsset(source.entry, "entry.js", `${app.id}: entry`);
  return relativeAsset((source.federation as Record<string, unknown> | undefined)?.remoteEntry, "remoteEntry.js", `${app.id}: federation.remoteEntry`);
};
export const createDevelopmentManifest = async (project: CamilleDevProject, app: CamilleDevApplication, origin: string): Promise<Record<string, unknown>> => {
  const source = await readJson(path.join(project.root, app.source, "camille.manifest.json"));
  const entry = await readDevelopmentRemoteEntry(project, app);
  const common = { ...source, id: app.id, allowedOrigins: [new URL(origin).origin], isolation: { mode: app.isolation }, routing: { ...((source.routing as Record<string, unknown>) ?? {}), basePath: app.routePrefix }, cachePolicy: app.cachePolicy } as Record<string, unknown>;
  delete common.integrity;
  delete common.moduleIntegrity;
  if (source.entryType === "module") {
    common.entry = new URL(entry, `${origin.replace(/\/$/, "")}/`).href;
    delete common.federation;
    return common;
  }
  const federation: Record<string, unknown> = { ...((source.federation as Record<string, unknown>) ?? {}), remoteName: app.remoteName, remoteEntry: new URL(entry, `${origin.replace(/\/$/, "")}/`).href };
  delete federation.integrity;
  delete federation.moduleIntegrity;
  return { ...common, entry: `${origin.replace(/\/$/, "")}/`, federation };
};
export const writeManifest = async (project: CamilleDevProject, app: CamilleDevApplication, origin: string, outputDirectory: string): Promise<string> => { await mkdir(outputDirectory, { recursive: true }); const file = path.join(outputDirectory, "camille.manifest.json"); await writeFile(file, `${JSON.stringify(await createDevelopmentManifest(project, app, origin), null, 2)}\n`); return file; };
export const writeHostCatalog = async (project: CamilleDevProject, entries: Array<{ id: string; manifest: string }>): Promise<string> => { const output = hostCatalogFile(project); await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, `${JSON.stringify({ catalogVersion: "1.0.0", applications: entries.map((entry) => ({ ...entry, enabled: true })) }, null, 2)}\n`); return output; };
export const verifyHostCatalog = async (project: CamilleDevProject): Promise<void> => {
  let catalog: Record<string, unknown>;
  try { catalog = await readJson(hostCatalogFile(project)); } catch { throw new Error(`Development catalog is missing. Start remotes first with the project's remotes command.`); }
  const applications = Array.isArray(catalog.applications) ? catalog.applications as Array<{ id?: unknown; manifest?: unknown; enabled?: unknown }> : [];
  const enabled = applications.filter((application) => application.enabled !== false);
  const ids = new Set(enabled.map(({ id }) => id));
  if (project.applications.some(({ id }) => !ids.has(id))) throw new Error("Development catalog does not contain every configured application; restart the remote development command");
  for (const application of enabled) {
    if (typeof application.manifest !== "string") throw new Error(`Development catalog has an invalid manifest URL for ${String(application.id)}`);
    try { const response = await fetch(application.manifest, { signal: AbortSignal.timeout(5_000) }); if (!response.ok) throw new Error(`HTTP ${response.status}`); }
    catch (error) { throw new Error(`Development manifest is unavailable for ${String(application.id)}: ${error instanceof Error ? error.message : String(error)}`); }
  }
};
