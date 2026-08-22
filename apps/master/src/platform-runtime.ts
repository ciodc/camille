import type { IntegratedMicroAppManifest } from "@camille/bridge-core";
import {
  PrefetchScheduler,
  RolloutResolver,
  RuntimeInspector,
  RuntimePluginManager,
  createServiceWorkerPolicy,
  type RuntimeInspectorRecord
} from "@camille/module-loader";

export interface CamilleDevTools {
  apps(): RuntimeInspectorRecord[];
  rollout(manifest: IntegratedMicroAppManifest, subjectId: string, tenantId?: string, canaryVersion?: string): { version: string; reason: string };
}

declare global { interface Window { __CAMILLE_DEVTOOLS__?: CamilleDevTools } }

export function createMasterPlatformRuntime() {
  const inspector = new RuntimeInspector();
  const plugins = new RuntimePluginManager([{
    name: "master-telemetry",
    afterMount: ({ manifest, instanceId }) => console.debug("[camille:plugin] mounted", manifest.id, instanceId),
    onFailure: ({ manifest, phase, error }) => console.error("[camille:plugin] failure", manifest.id, phase, error)
  }]);
  const prefetch = new PrefetchScheduler({
    fetcher: fetch,
    network: () => {
      const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: "slow-2g" | "2g" | "3g" | "4g" } }).connection;
      return { saveData: connection?.saveData, effectiveType: connection?.effectiveType };
    },
    idle: (callback) => { const requestIdle = (window as Window & { requestIdleCallback?: (handler: () => void) => number }).requestIdleCallback; if (requestIdle) requestIdle.call(window, callback); else globalThis.setTimeout(callback, 1); },
    observe: (element, callback) => {
      const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { observer.disconnect(); callback(); } });
      observer.observe(element); return () => observer.disconnect();
    }
  });
  const rollout = new RolloutResolver();

  if (import.meta.env.DEV) {
    window.__CAMILLE_DEVTOOLS__ = {
      apps: () => inspector.snapshot(),
      rollout: (manifest, subjectId, tenantId, canaryVersion) => rollout.resolve(manifest.rollout, { appId: manifest.id, subjectId, tenantId, stableVersion: manifest.version, canaryVersion })
    };
  }

  return {
    inspector,
    plugins,
    prefetch,
    registerOfflinePolicy(manifest: IntegratedMicroAppManifest, assets: string[]): void {
      const policy = createServiceWorkerPolicy(manifest.id, manifest.version, manifest.offlineCache, assets);
      if (!policy || !("serviceWorker" in navigator)) return;
      const blob = new Blob([policy.source], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      void navigator.serviceWorker.register(url, { scope: `/microapps/${manifest.id}/` }).finally(() => URL.revokeObjectURL(url));
    }
  };
}
