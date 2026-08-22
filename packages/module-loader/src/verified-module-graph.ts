import { parse } from "es-module-lexer/js";
import type { IntegrityMetadata } from "@camille/schema-core";

export interface VerifiedGraphSource { url: string; bytes: ArrayBuffer }
export type VerifiedGraphSourceLoader = (url: string, integrity: IntegrityMetadata, signal: AbortSignal) => Promise<VerifiedGraphSource>;
export type ModuleIntegrityMap = Readonly<Record<string, string>>;

export interface VerifyModuleGraphOptions {
  entry: string;
  entryIntegrity: IntegrityMetadata;
  moduleIntegrity?: Readonly<Record<string, IntegrityMetadata>>;
  signal: AbortSignal;
  loadSource: VerifiedGraphSourceLoader;
  assertAllowed(url: string): void;
}

const sri = ({ algorithm, digest }: IntegrityMetadata): string => `${algorithm}-${digest}`;

function addIntegrity(target: Map<string, IntegrityMetadata>, url: string, integrity: IntegrityMetadata): void {
  const previous = target.get(url);
  if (previous && sri(previous) !== sri(integrity)) throw new Error(`Module graph has conflicting integrity metadata for ${url}`);
  target.set(url, integrity);
}

function normalizeGraph(options: VerifyModuleGraphOptions): Map<string, IntegrityMetadata> {
  const normalized = new Map<string, IntegrityMetadata>();
  const entry = new URL(options.entry).href;
  options.assertAllowed(entry);
  addIntegrity(normalized, entry, options.entryIntegrity);
  for (const [specifier, integrity] of Object.entries(options.moduleIntegrity ?? {})) {
    const resolved = new URL(specifier, entry);
    if (resolved.hash) throw new Error(`Module integrity URL must not contain a fragment: ${specifier}`);
    options.assertAllowed(resolved.href);
    addIntegrity(normalized, resolved.href, integrity);
  }
  return normalized;
}

function resolveImport(specifier: string, parent: string): string {
  if (!specifier.startsWith("./") && !specifier.startsWith("../") && !specifier.startsWith("/") && !/^https?:\/\//.test(specifier)) {
    throw new Error(`Verified module ${parent} uses bare or unsupported import specifier "${specifier}"`);
  }
  const resolved = new URL(specifier, parent);
  if (resolved.hash) throw new Error(`Verified module ${parent} imports a URL fragment, which is not supported: ${specifier}`);
  return resolved.href;
}

async function dependencies(source: string, url: string): Promise<string[]> {
  let records: ReturnType<typeof parse>[0];
  try { [records] = parse(source); }
  catch (error) { throw new Error(`Unable to parse verified module ${url}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  const resolved: string[] = [];
  for (const record of records) {
    // es-module-lexer reports import.meta with d === -2; it is not a dependency.
    if (record.d === -2) continue;
    if (record.n === undefined) {
      if (record.d >= 0) throw new Error(`Verified module ${url} contains a computed dynamic import; every dependency must be statically enumerable`);
      continue;
    }
    resolved.push(resolveImport(record.n, url));
  }
  return resolved;
}

/** Verifies the declared ESM graph and proves that its import closure is complete before execution. */
export async function verifyModuleGraph(options: VerifyModuleGraphOptions): Promise<ModuleIntegrityMap> {
  const declared = normalizeGraph(options);
  const entry = new URL(options.entry).href;
  const pending = [entry];
  const visited = new Set<string>();
  while (pending.length > 0) {
    if (options.signal.aborted) throw options.signal.reason ?? new Error("Module graph verification aborted");
    const url = pending.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);
    const integrity = declared.get(url);
    if (!integrity) throw new Error(`Module ${url} is not declared in moduleIntegrity`);
    const source = await options.loadSource(url, integrity, options.signal);
    if (new URL(source.url).href !== url) throw new Error(`Verified module source URL mismatch: expected ${url}, received ${source.url}`);
    const imports = await dependencies(new TextDecoder().decode(source.bytes), url);
    for (const dependency of imports) {
      options.assertAllowed(dependency);
      if (!declared.has(dependency)) throw new Error(`Module ${dependency} imported by ${url} is not declared in moduleIntegrity`);
      if (!visited.has(dependency)) pending.push(dependency);
    }
  }
  const unreachable = [...declared.keys()].filter((url) => !visited.has(url));
  if (unreachable.length > 0) throw new Error(`moduleIntegrity declares unreachable modules: ${unreachable.join(", ")}`);
  return Object.fromEntries([...declared].map(([url, integrity]) => [url, sri(integrity)]));
}

const installedByDocument = new WeakMap<Document, Map<string, string>>();
const browserFetchRetries = new Map<string, number>();
const retryableStatuses = new Set([408, 425, 429, 500, 502, 503, 504]);
type BrowserImportShim = ((specifier: string, parentUrl?: string) => Promise<unknown>) & {
  addImportMap(importMap: { integrity: Record<string, string> }): void;
  version: string;
};
type ShimGlobal = typeof globalThis & {
  esmsInitOptions?: Record<string, unknown>;
  importShim?: BrowserImportShim;
};
let ownedBrowserShim: BrowserImportShim | undefined;
let browserShimPromise: Promise<BrowserImportShim> | undefined;

async function fetchVerifiedBrowserModule(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url).href;
  const retries = browserFetchRetries.get(url) ?? 0;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (init?.signal?.aborted) throw init.signal.reason ?? new Error("Verified ESM fetch aborted");
    try {
      const response = await fetch(input, init);
      if (response.ok || !retryableStatuses.has(response.status) || attempt === retries) return response;
      await response.body?.cancel();
    } catch (error) {
      lastError = error;
      if (init?.signal?.aborted || attempt === retries) throw error;
    }
  }
  throw lastError ?? new Error(`Verified ESM fetch failed for ${url}`);
}

async function getBrowserImportShim(): Promise<BrowserImportShim> {
  if (typeof document === "undefined") throw new Error("Verified ESM loading requires a browser document");
  const runtime = globalThis as ShimGlobal;
  if (runtime.importShim) {
    if (runtime.importShim !== ownedBrowserShim) throw new Error("Verified ESM loading cannot use an importShim runtime not initialized by Camille");
    return runtime.importShim;
  }
  browserShimPromise ??= (async () => {
    runtime.esmsInitOptions = {
      shimMode: true,
      enforceIntegrity: true,
      nativePassthrough: false,
      noLoadEventRetriggers: true,
      fetch: fetchVerifiedBrowserModule,
      version: "2.8.4"
    };
    await import("es-module-shims");
    const shim = runtime.importShim;
    if (!shim || shim.version !== "2.8.4") throw new Error("Camille could not initialize its verified ESM runtime");
    ownedBrowserShim = shim;
    return shim;
  })().catch((error) => {
    browserShimPromise = undefined;
    throw error;
  });
  return browserShimPromise;
}

/** Installs integrity metadata into Camille's enforced shim-mode ESM runtime. */
export async function installBrowserModuleIntegrity(integrity: ModuleIntegrityMap, retries = 0): Promise<void> {
  const shim = await getBrowserImportShim();
  let installed = installedByDocument.get(document);
  if (!installed) installedByDocument.set(document, installed = new Map());
  const additions: Record<string, string> = {};
  for (const [url, metadata] of Object.entries(integrity)) {
    const previous = installed.get(url);
    if (previous && previous !== metadata) throw new Error(`A different integrity digest is already installed for ${url}`);
    if (!previous) additions[url] = metadata;
  }
  if (Object.keys(additions).length > 0) {
    shim.addImportMap({ integrity: additions });
    for (const [url, metadata] of Object.entries(additions)) installed.set(url, metadata);
  }
  const retryCount = Number.isSafeInteger(retries) && retries > 0 ? retries : 0;
  for (const url of Object.keys(integrity)) {
    const normalized = new URL(url).href;
    browserFetchRetries.set(normalized, Math.max(browserFetchRetries.get(normalized) ?? 0, retryCount));
  }
}

/** Imports a graph only through the Camille-owned shim configured with enforced integrity. */
export async function importBrowserVerifiedModule(url: string, signal: AbortSignal): Promise<unknown> {
  if (signal.aborted) throw signal.reason ?? new Error("Verified ESM import aborted");
  return (await getBrowserImportShim())(url);
}
