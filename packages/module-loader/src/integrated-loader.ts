import type { MicroAppModule } from "@camille/bridge-core";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { IframeMicroAppModule, RuntimePluginManager, SharedDependencyGovernor } from "./platform-runtime.js";

export interface LocalIntegratedLoader {
  load(manifest: { id: string; version: string; entry: string }, signal?: AbortSignal): Promise<MicroAppModule>;
}

export interface RemoteIntegratedLoader {
  load(manifest: IntegratedMicroAppManifest, signal?: AbortSignal): Promise<MicroAppModule>;
}

export interface IntegratedModuleLoaderOptions {
  hostSharedDependencies?: Readonly<Record<string, string>>;
  plugins?: RuntimePluginManager;
  iframeTargetOrigin?(manifest: IntegratedMicroAppManifest): string | undefined;
}

function isRemoteEntry(manifest: IntegratedMicroAppManifest): boolean {
  if (manifest.entryType === "html") return true;
  try { return ["https:", "http:"].includes(new URL(manifest.entry).protocol); } catch { return false; }
}

export class IntegratedModuleLoader {
  private readonly dependencies = new SharedDependencyGovernor();
  constructor(private readonly local: LocalIntegratedLoader, private readonly remote: RemoteIntegratedLoader, private readonly options: IntegratedModuleLoaderOptions = {}) {}

  async load(manifest: IntegratedMicroAppManifest, signal?: AbortSignal): Promise<MicroAppModule> {
    const context = { manifest, attributes: {} };
    await this.options.plugins?.run("beforeManifestLoad", context);
    if (manifest.isolation?.mode === "iframe") {
      await this.options.plugins?.run("afterManifestLoad", context);
      return new IframeMicroAppModule({ url: manifest.entry, sandbox: manifest.isolation.sandbox, targetOrigin: this.options.iframeTargetOrigin?.(manifest), readyTimeoutMs: manifest.budgets?.mountMs });
    }
    const resolutions = this.dependencies.resolve(manifest.sharedDependencies, this.options.hostSharedDependencies ?? {});
    this.dependencies.assert(resolutions);
    const module = isRemoteEntry(manifest) ? await this.remote.load(manifest, signal) : await this.local.load(manifest, signal);
    await this.options.plugins?.run("afterManifestLoad", { manifest, attributes: { sharedDependencies: resolutions } });
    return module;
  }
}
