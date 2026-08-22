import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createHostRuntime, createIntegratedModuleLoader, type CamilleHostRuntime, type HostMenuProjection } from "@camille/host-config";
import { MicroAppRenderer, assertMicroAppSchema, type IntegratedMicroAppManifest, type MicroAppSchema } from "@camille/schema-page-react";
import { antSchemaRegistry } from "./schema-components";
import { resolveFrameworkDemoRuntime } from "./runtime-mode";
import "./styles.css";

const sources = {
  react: "@camille/framework-demo-users/integrated",
  vue: "@camille/framework-demo-operations/integrated"
} as const;
const schemaMenu: HostMenuProjection = { appId: "framework-demo-schema-page", path: "/demo/schema", title: "Declarative schema", visible: true };
const demoRuntime = resolveFrameworkDemoRuntime(import.meta.env.VITE_CAMILLE_CATALOG_URL, import.meta.env.DEV, import.meta.env.VITE_CAMILLE_REMOTE_ORIGINS);

function App() {
  const usersHost = useRef<HTMLDivElement>(null);
  const operationsHost = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState(() => window.location.pathname.startsWith("/demo/") ? window.location.pathname : "/demo/users");
  const [host, setHost] = useState<CamilleHostRuntime>();
  const [error, setError] = useState<string>();
  const [menu, setMenu] = useState<readonly HostMenuProjection[]>([]);
  const [manifests, setManifests] = useState<readonly IntegratedMicroAppManifest[]>([]);
  const [schemaPage, setSchemaPage] = useState<MicroAppSchema>();
  const [status, setStatus] = useState("Loading catalog…");

  useEffect(() => {
    if (!usersHost.current || !operationsHost.current) return;
    let disposed = false;
    let createdRuntime: CamilleHostRuntime | undefined;
    const router = {
      register: () => undefined,
      navigate: async (next: string, mode: "push" | "replace" = "push") => {
        if (mode === "replace") history.replaceState(null, "", next); else history.pushState(null, "", next);
        setPath(new URL(next, window.location.origin).pathname);
      },
      onChange: (listener: (next: string) => void) => {
        const onPop = () => {
          const next = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          setPath(window.location.pathname);
          if (window.location.pathname === "/demo/schema") {
            void createdRuntime?.leave().catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)); });
            return;
          }
          listener(next);
        };
        window.addEventListener("popstate", onPop);
        return () => window.removeEventListener("popstate", onPop);
      }
    };
    const loader = createIntegratedModuleLoader({ localModules: {
      [sources.react]: async () => (await import("@camille/framework-demo-users/integrated")).reactUsersMicroApp,
      [sources.vue]: async () => (await import("@camille/framework-demo-operations/integrated")).vueOperationsMicroApp
    }, fetcher: fetch, allowedOrigins: [window.location.origin, ...demoRuntime.manifestOrigins], transportPolicy: demoRuntime.allowInsecureLoopback ? { allowInsecureLoopback: true, integrity: "optional" } : undefined });
    const target = (route: `/${string}`) => route === "/demo/users" ? usersHost.current ?? undefined : operationsHost.current ?? undefined;
    void createHostRuntime({
      catalog: { url: demoRuntime.catalogUrl, allowedOrigins: [window.location.origin, ...demoRuntime.manifestOrigins], fetcher: fetch, transportPolicy: demoRuntime.allowInsecureLoopback ? { allowInsecureLoopback: true, integrity: "optional" } : undefined },
      permissions: { subject: { permissions: ["user.read", "operations.read"] } },
      adapters: { router, target, menu: { update: (next) => setMenu([...next, schemaMenu]) } },
      runtime: { moduleLoader: loader },
      diagnostics: (diagnostic) => { if (diagnostic.code === "HOST_CATALOG_READY") setStatus("Catalog validated · routes registered"); }
    }).then(async (created) => {
      if (disposed) { await created.destroy(); return; }
      createdRuntime = created;
      setHost(created); setManifests(created.manifests); setMenu([...created.menu, schemaMenu]);
      if (path === "/demo/schema") return;
      const initial = target(path as `/${string}`); if (initial) await created.mount(path as `/${string}`, initial);
    }).catch((reason) => { if (!disposed) { setStatus("Catalog loading failed"); setError(reason instanceof Error ? reason.message : String(reason)); } });
    void fetch("/schema-pages/operations.json").then((response) => { if (!response.ok) throw new Error(`Schema page request failed: ${response.status}`); return response.json(); }).then((value) => { assertMicroAppSchema(value); if (!disposed) setSchemaPage(value); }).catch((reason) => { if (!disposed) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { disposed = true; void createdRuntime?.destroy(); };
  // The host is created once; its own router adapter owns subsequent popstate updates.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigate = async (next: string) => {
    if (next === "/demo/schema") {
      try { await host?.leave(); history.pushState(null, "", next); setPath(next); }
      catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
      return;
    }
    if (!host) return;
    try { setError(undefined); const target = next === "/demo/users" ? usersHost.current : operationsHost.current; if (!target) return; await host.mount(next, target); history.pushState(null, "", next); setPath(next); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };

  return <div className="shell">
    <header className="hero"><div><p className="eyebrow">Camille Host Configuration Demo · {demoRuntime.mode} mode</p><h1>One factory. Multiple frameworks. Governed runtime.</h1><p>The host consumes a catalog, validates manifests, projects routes and menus, and delegates lifecycle to Camille.</p></div><div className="status"><span className="pulse"/> {status}</div></header>
    <nav className="tabs" aria-label="MicroApps">{menu.map((item) => <button type="button" key={item.path} className={path.startsWith(item.path) ? "active" : ""} onClick={() => void navigate(item.path)}>{item.title}<small>{item.appId}</small></button>)}</nav>
    {error && <aside className="error" role="alert">{error}</aside>}
    <main className="workspace"><section className="canvas"><div ref={usersHost} className="microapp-slot" hidden={!path.startsWith("/demo/users")} /><div ref={operationsHost} className="microapp-slot" hidden={!path.startsWith("/demo/operations")} />{path === "/demo/schema" && (schemaPage ? <MicroAppRenderer schema={schemaPage} routePath="/overview" registry={antSchemaRegistry} /> : <p>Loading declarative schema…</p>)}</section>
      <aside className="inspector"><h2>Host Runtime</h2><dl><div><dt>Status</dt><dd>{host?.status ?? status}</dd></div><div><dt>Routes</dt><dd>{host?.routes.length ?? 0} registered</dd></div><div><dt>Mode</dt><dd>{demoRuntime.mode}</dd></div><div><dt>Catalog</dt><dd>{demoRuntime.catalogUrl}</dd></div></dl><h2>Validated Manifests</h2>{manifests.map((manifest) => <details key={manifest.id} open><summary>{manifest.id} · validated</summary><dl><div><dt>Entry</dt><dd>{manifest.entry}</dd></div><div><dt>Routes</dt><dd>{manifest.routes.map((route) => route.path).join(", ")}</dd></div><div><dt>Isolation</dt><dd>{manifest.isolation?.mode ?? "shadow-dom"}</dd></div><div><dt>Cache</dt><dd>{manifest.cachePolicy ?? "unmount"}</dd></div></dl></details>)}</aside>
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(<App />);
