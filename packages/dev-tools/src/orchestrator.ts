import type { ChildProcess } from "node:child_process";
import { assertPortAvailable, spawnDevelopmentProcess, terminateDevelopmentProcesses } from "./index.js";
import { writeHostCatalog, writeManifest, createDevelopmentManifest } from "./catalog.js";
import { resolveDevelopmentEnvironment } from "./environment.js";
import { DevelopmentBuildQueue, type CachedApplication } from "./cache/builder.js";
import { startDevelopmentCacheGateway, type CacheApplicationState } from "./cache/server.js";
import { DevelopmentCacheStore } from "./cache/store.js";
import { fingerprintApplication } from "./cache/fingerprint.js";
import { allocateEphemeralPort, waitForHttp } from "./ports.js";
import type { CamilleDevApplication, CamilleDevProject } from "./project.js";
import { acquireDevelopmentSessionLock, clearDevelopmentSession, clearDevelopmentTemporaryStorage, writeDevelopmentSession } from "./session.js";

type LiveApplication = { application: CamilleDevApplication; port: number; origin: string; child: ChildProcess };
type RunMode = "selected" | "all" | "remotes";
type SignalProcess = Pick<NodeJS.Process, "once" | "removeListener">;

export const waitForExit = (children: ChildProcess[]) => new Promise<void>((resolve) => {
  if (!children.length) return resolve();
  let remaining = children.length;
  const completed = () => { remaining -= 1; if (remaining === 0) resolve(); };
  for (const child of children) {
    if (child.exitCode !== null || child.signalCode !== null) completed();
    else child.once("close", completed);
  }
});

export const installDevelopmentSignalHandlers = (
  stop: (signal: NodeJS.Signals) => Promise<void>,
  processLike: SignalProcess = process,
): (() => void) => {
  const interrupt = (signal: NodeJS.Signals) => { void stop(signal); };
  const onSigint = () => interrupt("SIGINT");
  const onSigterm = () => interrupt("SIGTERM");
  processLike.once("SIGINT", onSigint);
  processLike.once("SIGTERM", onSigterm);
  return () => {
    processLike.removeListener("SIGINT", onSigint);
    processLike.removeListener("SIGTERM", onSigterm);
  };
};

const selectApplications = (project: CamilleDevProject, mode: RunMode, appId?: string) => {
  const selected = appId ? project.applications.filter((app) => app.id === appId) : project.applications;
  const live = mode === "all" ? project.applications : selected;
  return { live, inactive: mode === "all" ? [] : project.applications.filter((app) => !live.some((candidate) => candidate.id === app.id)) };
};

const startLiveApplication = async (project: CamilleDevProject, app: CamilleDevApplication, usedPorts: Set<number>): Promise<LiveApplication> => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const port = await allocateEphemeralPort(usedPorts); usedPorts.add(port);
    const origin = `http://127.0.0.1:${port}`;
    await writeManifest(project, app, origin, `${project.root}/${app.source}/public`);
    const child = spawnDevelopmentProcess(["--filter", app.id, app.serveScript], { cwd: project.root, env: resolveDevelopmentEnvironment(app.environment, { CAMILLE_DEVELOPMENT: "true", CAMILLE_DEV_PORT: String(port), CAMILLE_HOST_ORIGIN: project.host.origin, CAMILLE_CATALOG_URL: project.catalogPath, CAMILLE_REACT_REFRESH: String(app.reactRefresh) }) });
    try { await waitForHttp(`${origin}${app.manifestPath}`, child); return { application: app, port, origin, child }; }
    catch (error) { lastError = error; terminateDevelopmentProcesses([child]); }
  }
  throw new Error(`${app.id}: failed to start after three generated-port attempts: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
};

export const createHostGenericEnvironment = (
  project: Pick<CamilleDevProject, "catalogPath" | "host">,
  entries: readonly { manifest: string }[],
): Record<string, string> => ({
  CAMILLE_DEVELOPMENT: "true",
  CAMILLE_HOST_ORIGIN: project.host.origin,
  CAMILLE_CATALOG_URL: project.catalogPath,
  CAMILLE_REMOTE_ORIGINS: JSON.stringify([...new Set(entries.map(({ manifest }) => new URL(manifest).origin))]),
});

const startHost = async (project: CamilleDevProject, entries: readonly { manifest: string }[], register: (child: ChildProcess) => void): Promise<void> => {
  const child = spawnDevelopmentProcess(["--filter", project.host.id, project.host.startScript], { cwd: project.root, env: resolveDevelopmentEnvironment(project.host.environment, createHostGenericEnvironment(project, entries)) });
  register(child);
  try { await waitForHttp(project.host.origin, child); } catch (error) { terminateDevelopmentProcesses([child]); throw error; }
};

const startDevelopmentLocked = async (project: CamilleDevProject, mode: RunMode, appId?: string): Promise<void> => {
  const { live: liveApps, inactive: inactiveApps } = selectApplications(project, mode, appId);
  await clearDevelopmentTemporaryStorage(project.root);
  const cache = await DevelopmentCacheStore.open(project.root, project.cache.maxBytes, project.cache.directory);
  const fingerprints = new Map<string, string>();
  for (const app of project.applications) { const { digest } = await fingerprintApplication(project.root, app); fingerprints.set(app.id, digest); cache.setDesired(app.id, digest); }
  await cache.save();

  const states = new Map<string, CacheApplicationState>();
  const activateCached = new Map<string, (result: CachedApplication) => void>();
  let gatewayOrigin = "";
  const queue = new DevelopmentBuildQueue(project, cache, () => gatewayOrigin, (id, state) => console.log(`[camille-dev:${id}] ${state}`));
  for (const app of inactiveApps) {
    const desiredFingerprint = fingerprints.get(app.id)!;
    const exact = cache.lookup(app.id, desiredFingerprint);
    const fallback = exact ?? cache.lastGood(app.id);
    let active: CachedApplication | undefined = fallback ? { appId: app.id, fingerprint: fallback.fingerprint, artifactDirectory: cache.artifactPath(app.id, fallback), manifestPath: `${cache.artifactPath(app.id, fallback)}/camille.manifest.json`, source: fallback === exact ? "hit" : "last-good", entry: fallback } : undefined;
    let activeTouched = false;
    const state: CacheApplicationState = {
      application: app, desiredFingerprint, effectiveFingerprint: active?.fingerprint ?? desiredFingerprint,
      manifest: () => createDevelopmentManifest(project, app, `${gatewayOrigin}/remotes/${app.id}/${state.effectiveFingerprint}`),
      resolve: async (requestedFingerprint) => {
        if (active && requestedFingerprint === active.fingerprint) { if (!activeTouched) { await cache.touch(app.id, active.fingerprint); activeTouched = true; } return active; }
        if (requestedFingerprint !== desiredFingerprint) throw new Error(`${app.id}: requested cache fingerprint is unavailable`);
        active = await queue.request(app, desiredFingerprint, "foreground"); state.effectiveFingerprint = active.fingerprint; return active;
      },
    };
    states.set(app.id, state);
    activateCached.set(app.id, (result) => { active = result; activeTouched = false; state.effectiveFingerprint = result.fingerprint; });
  }
  const usedPorts = new Set([project.host.port]);
  const gateway = inactiveApps.length ? await startDevelopmentCacheGateway({ states, hostOrigin: project.host.origin, excludedPorts: usedPorts }) : undefined;
  if (gateway) { gatewayOrigin = gateway.origin; usedPorts.add(gateway.port); try { await waitForHttp(`${gateway.origin}/health`); } catch (error) { await gateway.close().catch(() => undefined); throw error; } }

  const children: ChildProcess[] = [];
  let stopping = false;
  const stop = async (signal: NodeJS.Signals = "SIGTERM") => {
    if (stopping) return; stopping = true;
    queue.cancel();
    terminateDevelopmentProcesses(children, signal);
    await gateway?.close().catch(() => undefined);
    await clearDevelopmentSession(project.root);
  };
  const disposeSignalHandlers = installDevelopmentSignalHandlers(stop);
  try {
    const live: LiveApplication[] = [];
    for (const app of liveApps) { const running = await startLiveApplication(project, app, usedPorts); live.push(running); children.push(running.child); }
    const entries = project.applications.map((app) => {
      const direct = live.find((item) => item.application.id === app.id);
      return { id: app.id, manifest: direct ? `${direct.origin}${app.manifestPath}` : `${gateway!.origin}/manifests/${encodeURIComponent(app.id)}.json` };
    });
    await writeHostCatalog(project, entries);
    if (mode !== "remotes") await startHost(project, entries, (child) => children.push(child));
    await writeDevelopmentSession(project.root, { pid: process.pid, startedAt: new Date().toISOString(), host: project.host, gateway: gateway ? { port: gateway.port, origin: gateway.origin } : undefined, liveApplications: Object.fromEntries(live.map((item) => [item.application.id, { port: item.port, origin: item.origin }])) });
    if (mode !== "remotes") console.log(`\nCamille host ready. Visit ${project.host.origin}\n`);
    queue.warm(inactiveApps.map((app) => ({ app, fingerprint: fingerprints.get(app.id)! })), (result) => activateCached.get(result.appId)?.(result));
    await waitForExit(children);
  } finally { disposeSignalHandlers(); await stop(); }
};

export async function startDevelopment(project: CamilleDevProject, mode: RunMode, appId?: string): Promise<void> {
  if (appId && !project.applications.some((app) => app.id === appId)) throw new Error(`Unknown Camille development app: ${appId}`);
  if (mode !== "remotes") await assertPortAvailable(project.host.port, `host port ${project.host.port}`);
  const releaseLock = await acquireDevelopmentSessionLock(project.root);
  try { await startDevelopmentLocked(project, mode, appId); }
  finally { await releaseLock(); }
}
