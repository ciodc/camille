import { assertMicroAppSchema, type MicroAppSchema } from "@camille/schema-core";
import { digestMatches } from "@camille/module-loader";

export interface MicroAppRouteRegistration {
  appId: string;
  mountPath: `/${string}`;
  schemaUrl: string;
  menuUrl?: string;
}

export interface RemoteMenuItem {
  path?: `/${string}`;
  href?: string;
  name: string;
  icon?: string;
  permission?: string;
  children?: RemoteMenuItem[];
}

export interface RemoteMenuConfig {
  version: "1.0.0";
  appId: string;
  items: RemoteMenuItem[];
}

export interface LoadedMicroAppRoute {
  appId: string;
  /** Version the control plane selected, when resolved through a catalog. */
  schemaVersion?: string;
  routePath: `/${string}`;
  schema: MicroAppSchema;
  menu?: RemoteMenuConfig;
  registration: Readonly<MicroAppRouteRegistration>;
}

export type SchemaFetcher = (input: string, init: RequestInit & { signal: AbortSignal }) => Promise<Response>;

export interface SchemaIntegrity { algorithm: "sha256" | "sha384" | "sha512"; digest: string }

/** Where a schema lives for the version this subject should receive. */
export interface ResolvedSchemaLocation { url: string; version?: string; integrity?: SchemaIntegrity }

/**
 * Resolves an application id to a schema location.
 *
 * With no resolver the router uses the registration's static `schemaUrl`, which cannot be
 * versioned, canaried or rolled back. A catalog-backed resolver puts schema delivery on the same
 * control plane as module delivery.
 */
export interface SchemaResolver { resolve(appId: string, signal?: AbortSignal): Promise<ResolvedSchemaLocation> }

/** Parses `<algorithm>-<base64>` integrity metadata, as it appears in a catalog record. */
export function parseSchemaIntegrity(value: string | undefined): SchemaIntegrity | undefined {
  if (!value) return undefined;
  const match = /^(sha256|sha384|sha512)-([A-Za-z0-9+/]+={0,2})$/.exec(value.trim());
  if (!match) throw new Error(`Invalid schema integrity metadata: ${value}`);
  return { algorithm: match[1] as SchemaIntegrity["algorithm"], digest: match[2]! };
}

export interface MicroAppRouterOptions {
  /** Absolute origins this router may fetch schemas and menus from. Same-origin is always permitted. */
  allowedOrigins?: readonly string[];
  /** Base used to resolve relative registration URLs. Defaults to the document location when available. */
  baseUrl?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Supersedes each registration's static `schemaUrl` when supplied. */
  schemaResolver?: SchemaResolver;
  /**
   * Reject a schema that arrives without integrity metadata. Defaults to false so static
   * registrations keep working; hosts resolving through a catalog should set it.
   */
  requireSchemaIntegrity?: boolean;
}

export class MicroAppRouter {
  private readonly registrations: ReadonlyArray<Readonly<MicroAppRouteRegistration>>;
  private readonly fetcher: SchemaFetcher;

  private readonly allowedOrigins: readonly string[];
  private readonly baseUrl?: string;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly schemaResolver?: SchemaResolver;
  private readonly requireSchemaIntegrity: boolean;

  constructor(registrations: MicroAppRouteRegistration[], fetcher?: SchemaFetcher, options: MicroAppRouterOptions = {}) {
    this.registrations = [...registrations]
      .sort((left, right) => right.mountPath.length - left.mountPath.length)
      .map((registration) => Object.freeze({ ...registration }));
    const selectedFetcher = fetcher ?? globalThis.fetch;
    this.fetcher = (input, init) => selectedFetcher.call(globalThis, input, init);
    this.allowedOrigins = [...(options.allowedOrigins ?? [])];
    this.baseUrl = options.baseUrl ?? (typeof location !== "undefined" ? location.href : undefined);
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.maxBytes = options.maxBytes ?? 256 * 1024;
    this.schemaResolver = options.schemaResolver;
    this.requireSchemaIntegrity = options.requireSchemaIntegrity ?? false;
  }

  /** Resolves a registration URL and enforces the host-owned origin allowlist. */
  private resolveUrl(input: string, resource: string): string {
    let parsed: URL | undefined;
    try { parsed = new URL(input); } catch { parsed = undefined; }
    if (!parsed) return this.baseUrl ? new URL(input, this.baseUrl).href : input;
    if (this.baseUrl && parsed.origin === new URL(this.baseUrl).origin) return parsed.href;
    if (!this.allowedOrigins.includes(parsed.origin)) throw new Error(`${resource} origin is not allowed: ${parsed.origin}`);
    const loopback = parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (parsed.protocol !== "https:" && !loopback) throw new Error(`${resource} transport is not allowed: ${parsed.origin}`);
    return parsed.href;
  }

  /** Bounded, credential-free JSON retrieval across the schema trust boundary. */
  private async fetchJson(url: string, resource: string, signal: AbortSignal, integrity?: SchemaIntegrity): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error(`${resource} load timeout`)), this.timeoutMs);
    const abort = () => controller.abort(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    try {
      const response = await this.fetcher(url, { signal: controller.signal, credentials: "omit", redirect: "error", headers: { accept: "application/json" } });
      if (!response.ok) throw new Error(`Unable to load ${resource}: HTTP ${response.status}`);
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/json")) throw new Error(`Invalid ${resource}: unsupported content type "${contentType || "missing"}"`);
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > this.maxBytes) throw new Error(`Invalid ${resource}: response exceeds the ${this.maxBytes} byte limit`);
      // Verified before parse: a document that fails its digest is never handed to JSON.parse,
      // let alone to the renderer.
      if (integrity && !await digestMatches(bytes, integrity)) throw new Error(`Invalid ${resource}: integrity verification failed`);
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  }

  async load(pathname: string, signal: AbortSignal = new AbortController().signal): Promise<LoadedMicroAppRoute> {
    const registration = this.registrations.find(({ mountPath }) => pathname === mountPath || pathname.startsWith(`${mountPath}/`));
    if (!registration) throw new Error(`No MicroApp is mounted for "${pathname}"`);
    const routePath = pathname.slice(registration.mountPath.length) || "/";
    const located = this.schemaResolver ? await this.schemaResolver.resolve(registration.appId, signal) : undefined;
    if (this.requireSchemaIntegrity && !located?.integrity) throw new Error(`Schema for "${registration.appId}" is missing required integrity metadata`);
    const schemaUrl = this.resolveUrl(located?.url ?? registration.schemaUrl, `Schema for "${registration.appId}"`);
    const menuUrl = registration.menuUrl ? this.resolveUrl(registration.menuUrl, `Menu for "${registration.appId}"`) : undefined;
    const [schema, menuPayload] = await Promise.all([
      this.fetchJson(schemaUrl, `schema for "${registration.appId}"`, signal, located?.integrity),
      menuUrl ? this.fetchJson(menuUrl, `menu for "${registration.appId}"`, signal) : Promise.resolve(undefined)
    ]);
    assertMicroAppSchema(schema);
    if (schema.id !== registration.appId) throw new Error(`Loaded schema id "${schema.id}" does not match route app id "${registration.appId}"`);
    if (!schema.routes.some((route) => route.path === routePath)) throw new Error(`Route "${routePath}" is not declared by MicroApp "${schema.id}"`);
    const menu: RemoteMenuConfig | undefined = menuPayload === undefined ? undefined : validateMenu(menuPayload, registration);
    return { appId: registration.appId, schemaVersion: located?.version, routePath: routePath as `/${string}`, schema, menu, registration };
  }
}

function validateMenu(input: unknown, registration: Readonly<MicroAppRouteRegistration>): RemoteMenuConfig {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid remote menu: expected an object");
  const candidate = input as Record<string, unknown>;
  if (candidate.version !== "1.0.0") throw new Error('Invalid remote menu: version must be "1.0.0"');
  if (candidate.appId !== registration.appId) throw new Error(`Invalid remote menu: appId must be "${registration.appId}"`);
  if (!Array.isArray(candidate.items)) throw new Error("Invalid remote menu: items must be an array");
  const validateItems = (items: unknown[], parent: string): RemoteMenuItem[] => items.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`Invalid remote menu item at ${parent}/${index}`);
    const value = item as Record<string, unknown>;
    const hasPath = typeof value.path === "string";
    const hasHref = typeof value.href === "string";
    if (hasPath === hasHref) throw new Error(`Remote menu item at ${parent}/${index} must define exactly one of path or href`);
    if (hasPath && !(value.path as string).startsWith(`${registration.mountPath}/`)) throw new Error(`Menu path "${String(value.path)}" must stay within mount path "${registration.mountPath}"`);
    if (hasHref) {
      let protocol: string;
      try { protocol = new URL(value.href as string).protocol; } catch { throw new Error(`Invalid menu href "${String(value.href)}"`); }
      if (protocol !== "http:" && protocol !== "https:") throw new Error("Menu href must use http or https");
    }
    if (typeof value.name !== "string" || !value.name.trim()) throw new Error(`Invalid remote menu item name at ${parent}/${index}`);
    if (value.icon !== undefined && typeof value.icon !== "string") throw new Error(`Invalid remote menu item icon at ${parent}/${index}`);
    if (value.permission !== undefined && typeof value.permission !== "string") throw new Error(`Invalid remote menu item permission at ${parent}/${index}`);
    return {
      name: value.name,
      ...(hasPath ? { path: value.path as `/${string}` } : { href: value.href as string }),
      ...(value.icon ? { icon: value.icon } : {}),
      ...(value.permission ? { permission: value.permission } : {}),
      ...(Array.isArray(value.children) ? { children: validateItems(value.children, `${parent}/${index}/children`) } : {})
    };
  });
  return { version: "1.0.0", appId: registration.appId, items: validateItems(candidate.items, "/items") };
}
