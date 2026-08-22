import { RemoteModuleLoader } from "../../packages/module-loader/src/index.ts";

interface VerifiedLoadRequest {
  entry: string;
  entryDigest: string;
  moduleIntegrity?: Record<string, { algorithm: "sha384"; digest: string }>;
  retries: number;
}

declare global {
  interface Window {
    loadVerifiedModule(request: VerifiedLoadRequest): Promise<string>;
  }
}

window.loadVerifiedModule = async ({ entry, entryDigest, moduleIntegrity, retries }) => {
  const origin = new URL(entry).origin;
  const loader = new RemoteModuleLoader({
    runtimeVersion: "1.0.0",
    importer: (url) => import(/* @vite-ignore */ url),
    verifyIntegrity: async () => true,
    allowedOrigins: [origin],
    transportPolicy: { allowInsecureLoopback: true, integrity: "required" },
    fetcher: fetch,
    retries
  });
  const loaded = await loader.load({
    manifestVersion: "1.0.0",
    id: `browser-${crypto.randomUUID()}`,
    version: "1.0.0",
    runtimeRange: ">=1.0.0 <2.0.0",
    framework: "vanilla",
    entry,
    routes: [{ path: "/", title: "Browser verification" }],
    capabilities: [],
    allowedOrigins: [origin],
    integrity: { algorithm: "sha384", digest: entryDigest },
    moduleIntegrity
  });
  return String((loaded as typeof loaded & { marker?: string }).marker);
};
