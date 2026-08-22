import { declaredIsolationMode, type HostBridge, type MicroAppInstanceIdentity, type MicroAppManifest, type MicroAppModule } from "@camille/bridge-core";
import { createIsolatedHost, type DomIsolationMode, type ShadowHost } from "@camille/shadow-host";
import { LoadBudgetError, type CircuitBreaker, type HealthRegistry, type LoadBudget, type Telemetry } from "@camille/observability";

export type SandboxState = "mounted" | "active" | "inactive" | "suspended" | "destroyed";
interface ScopeFactory { createScope(manifest: MicroAppManifest, identity?: MicroAppInstanceIdentity): { bridge: HostBridge; revoke(): void } }
export class SandboxRuntimeError extends Error { constructor(public readonly appId: string, public readonly instanceId: string, public readonly phase: "bootstrap" | "mount" | "activate" | "deactivate" | "suspend" | "resume" | "snapshot" | "restore" | "unmount", cause: unknown) { super(`MicroApp "${appId}:${instanceId}" failed during ${phase}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause }); this.name = "SandboxRuntimeError"; } }
export interface SandboxInstance extends MicroAppInstanceIdentity { readonly state: SandboxState; activate(): Promise<void>; deactivate(): Promise<void>; suspend(): Promise<void>; resume(): Promise<void>; snapshot(): Promise<unknown>; restore(state: unknown): Promise<void>; unmount(): Promise<void> }
export interface RuntimeOperations { telemetry?: Telemetry; health?: HealthRegistry; budget?: LoadBudget; circuitBreaker?(instanceKey: string): CircuitBreaker; correlationId?(): string; onStateChange?(identity: MicroAppInstanceIdentity, state: SandboxState): void }
export type RuntimeHostFactory = (host: HTMLElement, theme: Readonly<Record<string, string>>, mode: DomIsolationMode) => ShadowHost;

export class SandboxRuntime {
  private readonly bootstrapped = new WeakSet<MicroAppModule>();
  private readonly activeInstances = new Map<string, Set<string>>();
  constructor(private readonly capabilities: ScopeFactory, private readonly hostFactory: RuntimeHostFactory = createIsolatedHost, private readonly theme: Readonly<Record<string, string>> = {}, private readonly operations: RuntimeOperations = {}) {}

  async mount(manifest: MicroAppManifest, module: MicroAppModule, hostElement: HTMLElement, requestedInstanceId?: string): Promise<SandboxInstance> {
    const instanceId = this.allocateInstance(manifest, requestedInstanceId);
    const identity = { appId: manifest.id, instanceId };
    const scope = this.capabilities.createScope(manifest, identity);
    // A manifest declares isolation as { mode, sandbox, ... }; casting the object to a mode string
    // meant a manifest asking for iframe isolation silently did not get it.
    const mode = declaredIsolationMode(manifest.isolation) as DomIsolationMode;
    const host = this.hostFactory(hostElement, this.theme, mode);
    const cleanups: Array<() => void | Promise<void>> = [];
    let state: SandboxState = "mounted";
    const instanceKey = `${manifest.id}:${instanceId}`;
    const correlationId = this.operations.correlationId?.();
    const transition = (next: SandboxState) => { state = next; this.operations.onStateChange?.(identity, next); };
    const destroyInfrastructure = async () => { for (const cleanup of cleanups.reverse()) await cleanup(); scope.revoke(); host.destroy(); this.releaseInstance(manifest.id, instanceId); };
    const run = async <T>(phase: SandboxRuntimeError["phase"], operation: () => T | Promise<T>): Promise<T> => {
      const started = Date.now();
      const execute = () => this.operations.circuitBreaker?.(instanceKey).execute(operation) ?? operation();
      try {
        const context = { appId: manifest.id, correlationId, attributes: { instanceId } };
        const result = this.operations.telemetry ? await this.operations.telemetry.span(`microapp.${phase}`, context, execute) : await execute();
        this.operations.budget?.assert(phase, Date.now() - started);
        this.operations.health?.set(instanceKey, "healthy");
        return result;
      } catch (error) {
        this.operations.health?.set(instanceKey, error instanceof LoadBudgetError ? "degraded" : "unhealthy", error instanceof Error ? error.message : String(error));
        throw error;
      }
    };
    try {
      if (!this.bootstrapped.has(module)) { await run("bootstrap", () => module.bootstrap?.()); this.bootstrapped.add(module); }
      await run("mount", () => module.mount({ appId: manifest.id, instanceId, target: host.target, shadowRoot: host.shadowRoot, bridge: scope.bridge, cleanup: { add: (cleanup) => cleanups.push(cleanup) } }));
      this.operations.onStateChange?.(identity, state);
    } catch (error) {
      await destroyInfrastructure();
      throw new SandboxRuntimeError(manifest.id, instanceId, this.bootstrapped.has(module) ? "mount" : "bootstrap", error);
    }
    return {
      ...identity,
      get state() { return state; },
      activate: async () => { if (state !== "mounted" && state !== "inactive") throw new Error(`Cannot activate from ${state}`); try { await run("activate", () => module.activate?.()); transition("active"); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "activate", error); } },
      deactivate: async () => { if (state !== "active") throw new Error(`Cannot deactivate from ${state}`); try { await run("deactivate", () => module.deactivate?.()); transition("inactive"); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "deactivate", error); } },
      suspend: async () => { if (state !== "active" && state !== "inactive") throw new Error(`Cannot suspend from ${state}`); try { await run("suspend", () => module.suspend?.()); transition("suspended"); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "suspend", error); } },
      resume: async () => { if (state !== "suspended") throw new Error(`Cannot resume from ${state}`); try { await run("resume", () => module.resume?.()); transition("active"); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "resume", error); } },
      snapshot: async () => { try { return await run("snapshot", () => module.snapshot?.()); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "snapshot", error); } },
      restore: async (snapshot) => { try { await run("restore", () => module.restore?.(snapshot)); } catch (error) { throw new SandboxRuntimeError(manifest.id, instanceId, "restore", error); } },
      unmount: async () => { if (state === "destroyed") return; try { await run("unmount", () => module.unmount()); await destroyInfrastructure(); transition("destroyed"); } catch (error) { scope.revoke(); host.destroy(); this.releaseInstance(manifest.id, instanceId); transition("destroyed"); throw new SandboxRuntimeError(manifest.id, instanceId, "unmount", error); } }
    };
  }

  private allocateInstance(manifest: MicroAppManifest, requested?: string): string {
    const current = this.activeInstances.get(manifest.id) ?? new Set<string>();
    const maximum = manifest.instancePolicy?.maximum ?? (manifest.instancePolicy?.multiple ? Number.POSITIVE_INFINITY : 1);
    if (current.size >= maximum) throw new Error(`Instance limit reached for ${manifest.id}`);
    const instanceId = requested ?? `${manifest.id}-${current.size + 1}`;
    if (current.has(instanceId)) throw new Error(`Duplicate instance ${manifest.id}:${instanceId}`);
    current.add(instanceId); this.activeInstances.set(manifest.id, current); return instanceId;
  }
  private releaseInstance(appId: string, instanceId: string): void { const current = this.activeInstances.get(appId); current?.delete(instanceId); if (!current?.size) this.activeInstances.delete(appId); }
}
