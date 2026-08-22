import type { HostCatalog } from "./index.js";

export interface DevelopmentCatalogEntry {
  id: string;
  origin: string;
  manifestPath?: string;
  enabled?: boolean;
}

export interface DevelopmentCatalogOptions {
  entries: readonly DevelopmentCatalogEntry[];
  allowInsecureLoopback: true;
}

export interface DevelopmentCatalogResult {
  catalog: HostCatalog;
  manifestAllowedOrigins: string[];
  transportPolicy: { allowInsecureLoopback: true; integrity: "optional" };
}

export class DevelopmentConfigError extends Error {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "DevelopmentConfigError";
  }
}

export function createDevelopmentCatalog({ entries, allowInsecureLoopback }: DevelopmentCatalogOptions): DevelopmentCatalogResult {
  if (allowInsecureLoopback !== true) {
    throw new DevelopmentConfigError("DEVELOPMENT_LOOPBACK_DISABLED", "allowInsecureLoopback must be true for local HTTP development");
  }
  const ids = new Set<string>();
  const origins = new Set<string>();
  const applications = entries.map(({ id, origin, manifestPath = "/camille.manifest.json", enabled }) => {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) || ids.has(id)) {
      throw new DevelopmentConfigError("DEVELOPMENT_CATALOG_INVALID", `Invalid or duplicate app id: ${id}`);
    }
    const url = new URL(origin);
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname) || !url.port) {
      throw new DevelopmentConfigError("DEVELOPMENT_ORIGIN_INVALID", `Development origin must be loopback HTTP with a port: ${origin}`);
    }
    if (origins.has(url.origin)) {
      throw new DevelopmentConfigError("DEVELOPMENT_ORIGIN_DUPLICATE", `Duplicate development origin: ${url.origin}`);
    }
    if (!manifestPath.startsWith("/")) {
      throw new DevelopmentConfigError("DEVELOPMENT_MANIFEST_PATH_INVALID", `Manifest path must be absolute: ${manifestPath}`);
    }
    ids.add(id);
    origins.add(url.origin);
    return { id, enabled, manifest: new URL(manifestPath, url).href };
  });
  return {
    catalog: { applications },
    manifestAllowedOrigins: [...origins],
    transportPolicy: { allowInsecureLoopback: true, integrity: "optional" },
  };
}
