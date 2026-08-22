export interface ViteRemoteServer {
  transformRequest(url: string): Promise<{ code: string } | null>;
  middlewares: { use(path: string, handler: (request: unknown, response: { statusCode: number; setHeader(name: string, value: string): void; end(body: string): void }, next: (error?: Error) => void) => void | Promise<void>): void };
}

export interface CamilleViteRemotePlugin {
  name: string;
  resolveId(id: string): string | undefined;
  load(id: string): string | undefined;
  config(): Record<string, unknown>;
  configureServer(server: ViteRemoteServer): void;
}

const virtualEntry = "virtual:camille-remote-entry";
const resolvedEntry = `\0${virtualEntry}`;

export function camilleViteRemote(modulePath: string, reactRefresh = process.env.VITE_CAMILLE_REACT_REFRESH === "true"): CamilleViteRemotePlugin {
  return {
    name: "camille-vite-remote",
    resolveId(id) { return id === virtualEntry ? resolvedEntry : undefined; },
    load(id) {
      if (id !== resolvedEntry) return undefined;
      const refresh = reactRefresh ? `const hostWindow = window; if (import.meta.hot && !hostWindow.__vite_plugin_react_preamble_installed__) { const refresh = await import(/* @vite-ignore */ "/@react-refresh"); refresh.injectIntoGlobalHook(hostWindow); hostWindow.$RefreshReg$ = () => undefined; hostWindow.$RefreshSig$ = () => (type) => type; hostWindow.__vite_plugin_react_preamble_installed__ = true; }` : "";
      return `async function loadMicroapp() { ${refresh} return import(${JSON.stringify(modulePath)}); } export async function get(exposedModule) { if (exposedModule !== "./microapp") throw new Error(\`Unknown Camille microapp module: \${exposedModule}\`); return loadMicroapp; } export async function init() {} export default { get, init };`;
    },
    config() { return { build: { rollupOptions: { input: { index: "index.html", remoteEntry: virtualEntry }, preserveEntrySignatures: "strict", output: { entryFileNames: (chunk: { name: string }) => chunk.name === "remoteEntry" ? "remoteEntry.js" : "assets/[name]-[hash].js" } } } }; },
    configureServer(server) {
      server.middlewares.use("/remoteEntry.js", async (_request, response, next) => {
        try { const transformed = await server.transformRequest(virtualEntry); if (!transformed) return next(); response.statusCode = 200; response.setHeader("content-type", "text/javascript; charset=utf-8"); response.end(transformed.code); }
        catch (error) { next(error as Error); }
      });
    }
  };
}
