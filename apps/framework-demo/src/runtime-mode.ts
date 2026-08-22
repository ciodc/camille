export type FrameworkDemoMode = "integrated" | "remote";

export interface FrameworkDemoRuntime {
  catalogUrl: string;
  mode: FrameworkDemoMode;
  allowInsecureLoopback: boolean;
  manifestOrigins: string[];
}

function parseManifestOrigins(value: string | undefined, development: boolean, remote: boolean): string[] {
  if (!development || !remote || !value) return [];
  let origins: unknown;
  try { origins = JSON.parse(value); }
  catch { throw new Error("VITE_CAMILLE_REMOTE_ORIGINS must be a JSON array of loopback origins"); }
  if (!Array.isArray(origins) || !origins.every((origin) => typeof origin === "string")) {
    throw new Error("VITE_CAMILLE_REMOTE_ORIGINS must be a JSON array of loopback origins");
  }
  return origins.map((origin) => {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(url.hostname) || !url.port) {
      throw new Error(`Generated manifest origin must be an explicit loopback HTTP origin: ${origin}`);
    }
    return url.origin;
  });
}

/**
 * Chooses which catalog the demo host consumes, and whether loopback http is permitted.
 *
 * These are independent. The mode selects the catalog — the checked-in one for the integrated
 * walkthrough, a generated one when the dev tooling supplies it. Whether `http://127.0.0.1` is an
 * acceptable transport depends only on running against a development server, and both modes do.
 * Tying the allowance to the mode meant the integrated walkthrough rejected the very origin it was
 * served from, and the catalog never loaded.
 */
export function resolveFrameworkDemoRuntime(
  catalogUrl: string | undefined,
  development: boolean = import.meta.env.DEV,
  remoteOrigins: string | undefined = import.meta.env.VITE_CAMILLE_REMOTE_ORIGINS
): FrameworkDemoRuntime {
  return {
    catalogUrl: catalogUrl ?? "/camille-catalog.json",
    mode: catalogUrl ? "remote" : "integrated",
    allowInsecureLoopback: development,
    manifestOrigins: parseManifestOrigins(remoteOrigins, development, Boolean(catalogUrl))
  };
}
