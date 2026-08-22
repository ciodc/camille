// Must stay first: installs the Fast Refresh preamble that the shell's CSP blocks Vite from
// injecting inline. Any component module evaluated before it throws "can't detect preamble".
import "./react-refresh-preamble.js";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppstoreOutlined, CodeOutlined } from "@ant-design/icons";
import { ProLayout } from "@ant-design/pro-components";
import { Alert, Breadcrumb, ConfigProvider } from "antd";
import type { IntegratedMicroAppManifest, MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
import { validateIntegratedManifest } from "@camille/schema-core";
import { CapabilityManager } from "@camille/capability-manager";
import { TopicEventBus } from "@camille/event-bus";
import { PermissionEngine } from "@camille/permission-engine";
import { EndpointIdentityProvider, StaticIdentityProvider, anonymousSubject, type IdentityProvider } from "@camille/permission-engine/identity";
import { createCamille } from "@camille/runtime";
import { createSandboxedApplicationLoader } from "@camille/runtime/adapters";
import { SandboxRuntime } from "@camille/sandbox-runtime";
import { NamespacedStateStore } from "@camille/state-bridge";
import { IntegratedModuleLoader, LocalModuleLoader, RemoteModuleLoader, verifyFetchedIntegrity } from "@camille/module-loader";
import { CircuitBreaker, HealthRegistry, LoadBudget, Telemetry, correlationId } from "@camille/observability";
import { browserKeyValueStore, createPlatformServices } from "@camille/platform-services";
import { PolicyEngine } from "@camille/policy-engine";
import reactManifestJson from "../../examples/user-center/integrated-manifest.json";
import vueManifestJson from "../../examples/operations-dashboard/integrated-manifest.json";
import { SubAppErrorBoundary } from "./error-boundary.js";
import { BrowserRouterAdapter } from "./browser-router.js";
import { MasterEmbeddedRoute } from "./embedded-route.js";
import { createMasterPlatformRuntime } from "./platform-runtime.js";
import "antd/dist/reset.css";
import "./styles.css";

// Bundled manifests cross the same trust boundary as remote ones and are held to the same
// validator, so there is only one definition of a valid manifest in the system.
function canonical(input: unknown): IntegratedMicroAppManifest {
  const result = validateIntegratedManifest(input);
  if (!result.ok) throw new Error(`Invalid integrated manifest: ${result.errors.map((issue: { path: string; message: string }) => `${issue.path} ${issue.message}`).join("; ")}`);
  return result.value;
}
function payloadValidator(schema: Record<string, unknown>): (payload: unknown) => boolean { return (payload) => { if (schema.type === "object" && (typeof payload !== "object" || payload === null || Array.isArray(payload))) return false; return !Array.isArray(schema.required) || schema.required.every((key) => typeof key === "string" && key in (payload as Record<string, unknown>)); }; }
const canonicalManifests = { react: canonical(reactManifestJson), vue: canonical(vueManifestJson) };
const canonicalById = new Map(Object.values(canonicalManifests).map((manifest) => [manifest.id, manifest]));
const initialPath = import.meta.env.MODE === "vue" ? "/vue/users" : "/react/users";
const platform = createMasterPlatformRuntime();
/**
 * A production host points this at its own session endpoint. The static provider exists only so
 * local development has a subject; it is never the default in a built bundle.
 */
const identityProvider: IdentityProvider = import.meta.env.VITE_IDENTITY_ENDPOINT
  ? new EndpointIdentityProvider({ endpoint: import.meta.env.VITE_IDENTITY_ENDPOINT, onError: (error) => console.error("[camille:identity]", error) })
  : new StaticIdentityProvider(import.meta.env.DEV ? { subjectId: "local-dev", permissions: ["user.read", "operations.read"] } : undefined);

const menu = [
  { path: "/react/users", name: "React project", icon: <CodeOutlined /> },
  { path: "/vue/users", name: "Vue project", icon: <AppstoreOutlined /> }
];

function lazyModule(manifest: IntegratedMicroAppManifest, load: () => Promise<MicroAppModule>): MicroAppModule {
  let loaded: MicroAppModule | undefined;
  return {
    async bootstrap() { loaded ??= await load(); await loaded.bootstrap?.(); },
    async mount(context: MicroAppMountContext) { loaded ??= await load(); const pluginContext = { manifest, instanceId: context.instanceId, attributes: {} }; await platform.plugins.run("beforeMount", pluginContext); try { await loaded.mount(context); await platform.plugins.run("afterMount", pluginContext); } catch (error) { await platform.plugins.failure({ ...pluginContext, phase: "mount", error }); throw error; } },
    async activate() { await loaded?.activate?.(); }, async deactivate() { await loaded?.deactivate?.(); }, async suspend() { await loaded?.suspend?.(); }, async resume() { await loaded?.resume?.(); },
    async snapshot() { return loaded?.snapshot?.(); }, async restore(state) { await loaded?.restore?.(state); },
    async unmount() { if (loaded) await platform.plugins.run("beforeUnmount", { manifest, attributes: {} }); await loaded?.unmount(); loaded = undefined; }
  };
}
async function loadReactUsersModule(): Promise<MicroAppModule> {
  // The Fast Refresh preamble is installed by ./react-refresh-preamble.js at entry time.
  return (await import("@camille/react-demo/integrated")).reactUsersModule;
}
const localModules = new LocalModuleLoader({
  "@camille/react-demo/integrated": loadReactUsersModule,
  "@camille/vue-demo/integrated": async () => (await import("@camille/vue-demo/integrated")).vueUsersModule
});
// Capability versions the host actually implements. Without this map the manifest's declared
// versions are accepted unchecked.
const supportedCapabilities: Readonly<Record<string, readonly string[]>> = {
  navigation: ["1.0"], "events.publish": ["1.0"], "events.subscribe": ["1.0"], "state.read": ["1.0"], "state.write": ["1.0"],
  "theme.read": ["1.0"], "telemetry.emit": ["1.0"], logger: ["1.0"], http: ["1.0"], storage: ["1.0"], dialog: ["1.0"],
  notification: ["1.0"], i18n: ["1.0"], config: ["1.0"], "feature-flags": ["1.0"], "route.read": ["1.0"], "route.write": ["1.0"]
};
const hostAllowedOrigins = (import.meta.env.VITE_ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
const remoteModules = new RemoteModuleLoader({
  runtimeVersion: "1.0.0",
  importer: async (url) => import(/* @vite-ignore */ url),
  verifyIntegrity: (url, integrity, signal) => verifyFetchedIntegrity(url, integrity, signal),
  fetcher: fetch,
  retries: 1,
  timeoutMs: 10_000,
  supportedCapabilities,
  ...(hostAllowedOrigins.length > 0 ? { allowedOrigins: hostAllowedOrigins } : {}),
  transportPolicy: { allowInsecureLoopback: import.meta.env.DEV, integrity: "required" }
});
const integratedModules = new IntegratedModuleLoader(localModules, remoteModules, { hostSharedDependencies: { react: "19.0.0", "react-dom": "19.0.0", vue: "3.5.13" }, plugins: platform.plugins });
const reactUsersModule = lazyModule(canonicalManifests.react, () => integratedModules.load(canonicalManifests.react));
const vueUsersModule = lazyModule(canonicalManifests.vue, () => integratedModules.load(canonicalManifests.vue));

function MasterApp() {
  const reactHost = useRef<HTMLDivElement>(null); const vueHost = useRef<HTMLDivElement>(null);
  const [activePath, setActivePath] = useState(initialPath); const [breadcrumbs, setBreadcrumbs] = useState<string[]>([]); const [error, setError] = useState<string>(); const [subjectId, setSubjectId] = useState<string>();
  const routerRef = useRef<BrowserRouterAdapter | undefined>(undefined);

  useEffect(() => {
    if (!reactHost.current || !vueHost.current) return;
    const reactTarget = reactHost.current; const vueTarget = vueHost.current;
    let router: BrowserRouterAdapter | undefined; let controllerRef: { destroy(): Promise<void> } | undefined; let disposed = false;
    const routeBridge = new MasterEmbeddedRoute(window);

    // The kernel is built for a known subject: permissions come from the identity source, and the
    // durable storage capability is keyed by it. Constructing either before the subject resolves
    // would mean a signed-out scope that a later sign-in silently inherits.
    const boot = async () => {
    const subject = await identityProvider.resolve() ?? anonymousSubject;
    if (disposed) return;
    setSubjectId(subject.subjectId);
    const permissions = new PermissionEngine({ permissions: subject.permissions, attributes: subject.attributes });
    const canAccess = (permission?: string) => !permission || permissions.has(permission);
    const policy = new PolicyEngine([{ appId: "*", capability: "storage", action: "*", resource: "users", effect: "allow" }], { record: (event) => console.debug("[camille:audit]", event) });
    const services = createPlatformServices({
      appId: "master",
      // Storage is durable, so it must be scoped to the subject that owns it.
      subjectId: subject.subjectId,
      ...(subject.tenantId ? { tenantId: subject.tenantId } : {}),
      // The host owns platform globals and hands them to the capability layer; sub-apps reach
      // storage only through the capability, which check:platform-globals enforces.
      storage: typeof localStorage !== "undefined" ? browserKeyValueStore(localStorage) : undefined,
      authorize: (request) => policy.authorize(request),
      fetcher: fetch, httpOrigins: [], storageNamespaces: ["users"],
      config: { environment: import.meta.env.MODE }, flags: {}, messages: {}
    });
    const manager = new CapabilityManager({ events: new TopicEventBus(Object.fromEntries(Object.values(canonicalManifests).flatMap((manifest) => (manifest.events?.publish ?? []).map((event) => [event.topic, payloadValidator(event.payloadSchema)])))), state: new NamespacedStateStore(), canAccess, navigate: async (_appId, path) => { await router!.go(path); }, route: routeBridge, theme: { colorPrimary: "#315bea", surface: "#ffffff" }, telemetry: () => {}, logger: console, services, authorize: (request) => policy.authorize(request),
      // Events and state are partitioned by tenant. The kernel is rebuilt when identity changes,
      // so reading the resolved subject here cannot serve a stale tenant to a later scope.
      partition: () => subject.tenantId });
    const health = new HealthRegistry(); const breakers = new Map<string, CircuitBreaker>();
    const runtime = new SandboxRuntime(manager, undefined, { colorPrimary: "#315bea", surface: "#ffffff" }, {
      telemetry: new Telemetry({ emit: (record) => console.debug("[camille]", record) }), health,
      budget: new LoadBudget({ mountMs: 5000, activateMs: 1000, deactivateMs: 1000, unmountMs: 2000 }),
      circuitBreaker: (instanceKey) => { let breaker = breakers.get(instanceKey); if (!breaker) breakers.set(instanceKey, breaker = new CircuitBreaker({ failureThreshold: 3, resetMs: 30_000 })); return breaker; }, correlationId,
      onStateChange: ({ appId, instanceId }, state) => { const definition = canonicalById.get(appId); if (!definition) return; try { platform.inspector.update(appId, instanceId, { state }); } catch { platform.inspector.register(definition, instanceId); platform.inspector.update(appId, instanceId, { state }); } }
    });
    const modulesById = new Map([[canonicalManifests.react.id, reactUsersModule], [canonicalManifests.vue.id, vueUsersModule]]);
    const moduleLoader = createSandboxedApplicationLoader({ load: async (manifest) => { const module = modulesById.get(manifest.id); if (!module) throw new Error(`No master module registered for ${manifest.id}`); return module; } }, runtime);
    const controller = createCamille({ permissions, moduleLoader, diagnostics: (diagnostic) => { if (diagnostic.code.endsWith("FAILED")) console.error("[camille:runtime]", diagnostic); } });
    for (const [key, manifest] of Object.entries(canonicalManifests)) { const host = key === "react" ? reactTarget : vueTarget; platform.prefetch.schedule(manifest.prefetch, [{ url: manifest.entry, kind: manifest.entryType === "html" ? "html" : "script" }], host); platform.registerOfflinePolicy(manifest, [manifest.entry]); }
    // Seed the URL from the initial route when the browser opened on an unknown path. The kernel
    // built here lives for the shell's lifetime, so this effect deliberately runs once.
    const known = Object.values(canonicalManifests).some((manifest) => manifest.routes.some((route) => route.path === window.location.pathname)); if (!known) history.replaceState(null, "", initialPath);
    router = new BrowserRouterAdapter(window, async (path) => {
      const manifest = Object.values(canonicalManifests).find((candidate) => candidate.routes.some((route) => route.path === path));
      if (!manifest) throw new Error(`No registered MicroApp route for "${path}"`);
      const host = manifest.id === canonicalManifests.react.id ? reactTarget : vueTarget;
      await controller.mount(path, host);
      const route = manifest.routes.find((candidate) => candidate.path === path)!;
      routeBridge.publish(path); setActivePath(path); setBreadcrumbs([manifest.framework === "react" ? "React project" : "Vue project", route.title]);
    });
    routeBridge.bind((path, replace) => router!.go(path, replace));
    routerRef.current = router;
    controllerRef = controller;
    await controller.registerApp(canonicalManifests.react);
    await controller.registerApp(canonicalManifests.vue);
    if (!disposed) await router.start();
    };

    void boot().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    return () => { disposed = true; router?.stop(); void controllerRef?.destroy(); };
  }, []);

  const navigate = async (path: string) => { try { setError(undefined); await routerRef.current?.go(path); } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); } };
  return <ConfigProvider theme={{ token: { colorPrimary: "#315bea" } }}><ProLayout title="Camille Master" layout="side" fixedHeader fixSiderbar location={{ pathname: activePath }} route={{ routes: menu }} menuItemRender={(item, dom) => <a href={item.path} onClick={(event) => { event.preventDefault(); void navigate(String(item.path)); }}>{dom}</a>}><main className="master-content"><Breadcrumb items={breadcrumbs.map((title) => ({ title }))} />{subjectId === "anonymous" && <Alert type="warning" message="Signed out — no permissions granted" showIcon />}{error && <Alert type="error" message={error} showIcon />}<SubAppErrorBoundary appId="user-center" onError={(appId, reason) => console.error("[camille:subapp]", appId, reason)}><div ref={reactHost} hidden={activePath !== "/react/users"} className="subapp-slot" /></SubAppErrorBoundary><SubAppErrorBoundary appId="operations-dashboard" onError={(appId, reason) => console.error("[camille:subapp]", appId, reason)}><div ref={vueHost} hidden={activePath !== "/vue/users"} className="subapp-slot" /></SubAppErrorBoundary></main></ProLayout></ConfigProvider>;
}

createRoot(document.getElementById("root")!).render(<MasterApp />);
