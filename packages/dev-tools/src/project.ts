import { readFile, stat } from "node:fs/promises";
import path from "node:path";

export interface CamilleDevApplication {
  id: string;
  source: string;
  manifestPath: `/${string}`;
  buildScript: string;
  serveScript: string;
  routePrefix: string;
  remoteName: string;
  isolation: string;
  cachePolicy: string;
  environment: Record<string, string>;
  checkScript?: string;
  fingerprintFiles: string[];
  fingerprintEnvironment: string[];
  reactRefresh: boolean;
}

export interface CamilleDevCacheOptions {
  directory: string;
  buildConcurrency: number;
  backgroundConcurrency: number;
  maxBytes: number;
}

export interface CamilleDevProject {
  root: string;
  host: { id: string; port: number; origin: string; startScript: string; source: string; publicDirectory: string; environment: Record<string, string> };
  catalogPath: `/${string}`;
  cache: CamilleDevCacheOptions;
  applications: CamilleDevApplication[];
}

type DevelopmentConfig = {
  host?: { id?: string; port?: number; startScript?: string; source?: string; publicDirectory?: string; environment?: unknown };
  hostOrigin?: string;
  catalogPath?: string;
  cache?: Partial<CamilleDevCacheOptions>;
  applications?: Array<Partial<CamilleDevApplication> & { id?: string }>;
};
type ProductionConfig = { applications?: Array<{ id?: string; source?: string; enabled?: boolean; routePrefix?: string; remoteName?: string; isolation?: string; cachePolicy?: string }> };

const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, "utf8")) as T;
const isPort = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1024 && (value as number) <= 65535;
const isSafeApplicationId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
const isStringMap = (value: unknown): value is Record<string, string> => !!value && typeof value === "object" && !Array.isArray(value) && Object.values(value as Record<string, unknown>).every((item) => typeof item === "string");
const isProjectRelative = (value: unknown): value is string => typeof value === "string" && value.length > 0 && !path.isAbsolute(value) && !value.split(/[\\/]/).includes("..");
const stringList = (value: unknown, label: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every(isProjectRelative)) throw new DevelopmentProjectError(`${label} must contain project-relative paths`);
  return [...value];
};

export class DevelopmentProjectError extends Error {}

export async function loadCamilleDevProject(root: string, configPath = "config/camille-dev-apps.json"): Promise<CamilleDevProject> {
  const config = await readJson<DevelopmentConfig>(path.join(root, configPath));
  const production = await readJson<ProductionConfig>(path.join(root, "config/camille-apps.json"));
  const hostPort = config.host?.port ?? Number(new URL(config.hostOrigin ?? "http://localhost:8092").port);
  const hostId = config.host?.id ?? "app-manager-core";
  if (!isPort(hostPort)) throw new DevelopmentProjectError("host.port must be an integer between 1024 and 65535");
  if (!hostId) throw new DevelopmentProjectError("host.id is required");
  const hostSource = config.host?.source ?? `apps/${hostId}`;
  const hostPublicDirectory = config.host?.publicDirectory ?? "public";
  if (!isProjectRelative(hostSource) || !isProjectRelative(hostPublicDirectory)) throw new DevelopmentProjectError("host.source and host.publicDirectory must stay inside the project");
  if (config.host?.environment !== undefined && !isStringMap(config.host.environment)) throw new DevelopmentProjectError("host.environment must be a map of string values");
  if (!config.catalogPath?.startsWith("/")) throw new DevelopmentProjectError("catalogPath must be an absolute path");
  const cache: CamilleDevCacheOptions = {
    directory: config.cache?.directory ?? ".camille/cache/dev-remotes",
    buildConcurrency: config.cache?.buildConcurrency ?? 2,
    backgroundConcurrency: config.cache?.backgroundConcurrency ?? 1,
    maxBytes: config.cache?.maxBytes ?? 5_368_709_120,
  };
  if (path.isAbsolute(cache.directory) || cache.directory.split(/[\\/]/).includes("..")) throw new DevelopmentProjectError("cache.directory must stay inside the project");
  if (!Number.isInteger(cache.buildConcurrency) || cache.buildConcurrency < 1) throw new DevelopmentProjectError("cache.buildConcurrency must be positive");
  if (!Number.isInteger(cache.backgroundConcurrency) || cache.backgroundConcurrency < 1 || cache.backgroundConcurrency > cache.buildConcurrency) throw new DevelopmentProjectError("cache.backgroundConcurrency must be between 1 and buildConcurrency");
  if (!Number.isSafeInteger(cache.maxBytes) || cache.maxBytes < 1) throw new DevelopmentProjectError("cache.maxBytes must be positive");
  const prodById = new Map<string, NonNullable<ProductionConfig["applications"]>[number]>();
  for (const productionApp of production.applications ?? []) {
    if (productionApp.enabled === false) continue;
    if (!isSafeApplicationId(productionApp.id)) throw new DevelopmentProjectError(`Invalid application id: ${String(productionApp.id ?? "unknown")}`);
    if (prodById.has(productionApp.id)) throw new DevelopmentProjectError(`Duplicate enabled production application id: ${productionApp.id}`);
    prodById.set(productionApp.id, productionApp);
  }
  const applications: CamilleDevApplication[] = [];
  const ids = new Set<string>();
  for (const item of config.applications ?? []) {
    if (!isSafeApplicationId(item.id) || ids.has(item.id)) throw new DevelopmentProjectError(`Invalid application id: ${String(item.id ?? "unknown")}`);
    if ("port" in item) throw new DevelopmentProjectError(`${item.id}: application ports are allocated by dev-tools`);
    const prod = prodById.get(item.id);
    if (!prod?.source || !prod.remoteName || !prod.routePrefix) throw new DevelopmentProjectError(`${item.id}: missing enabled production catalog metadata`);
    const source = item.source ?? prod.source;
    const sourcePath = path.resolve(root, source);
    if (!sourcePath.startsWith(path.resolve(root) + path.sep) || !(await stat(sourcePath)).isDirectory()) throw new DevelopmentProjectError(`${item.id}: invalid source ${source}`);
    const manifestPath = item.manifestPath ?? "/camille.manifest.json";
    if (!manifestPath.startsWith("/")) throw new DevelopmentProjectError(`${item.id}: manifestPath must be absolute`);
    if (!item.buildScript || !item.serveScript) throw new DevelopmentProjectError(`${item.id}: buildScript and serveScript are required`);
    if (item.environment !== undefined && !isStringMap(item.environment)) throw new DevelopmentProjectError(`${item.id}: environment must be a map of string values`);
    if (item.checkScript !== undefined && (typeof item.checkScript !== "string" || !item.checkScript)) throw new DevelopmentProjectError(`${item.id}: checkScript must be a non-empty string`);
    if (item.reactRefresh !== undefined && typeof item.reactRefresh !== "boolean") throw new DevelopmentProjectError(`${item.id}: reactRefresh must be boolean`);
    applications.push({ id: item.id, source, manifestPath: manifestPath as `/${string}`, buildScript: item.buildScript, serveScript: item.serveScript, routePrefix: prod.routePrefix, remoteName: prod.remoteName, isolation: prod.isolation ?? "light-dom", cachePolicy: prod.cachePolicy ?? "unmount", environment: item.environment ?? {}, checkScript: item.checkScript, fingerprintFiles: stringList(item.fingerprintFiles, `${item.id}: fingerprintFiles`), fingerprintEnvironment: stringList(item.fingerprintEnvironment, `${item.id}: fingerprintEnvironment`), reactRefresh: item.reactRefresh ?? false });
    ids.add(item.id);
  }
  for (const id of prodById.keys()) {
    if (!ids.has(id)) throw new DevelopmentProjectError(`Enabled production application is missing development configuration: ${id}`);
  }
  if (!applications.length) throw new DevelopmentProjectError("At least one application is required");
  return { root, host: { id: hostId, port: hostPort, origin: `http://localhost:${hostPort}`, startScript: config.host?.startScript ?? "serve", source: hostSource, publicDirectory: hostPublicDirectory, environment: config.host?.environment ?? {} }, catalogPath: config.catalogPath as `/${string}`, cache, applications };
}
