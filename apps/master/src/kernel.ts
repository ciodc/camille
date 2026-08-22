import type { MicroAppManifest, MicroAppModule } from "@camille/bridge-core";
import type { SandboxInstance, SandboxRuntime } from "@camille/sandbox-runtime";
export interface HistoryAdapter { pushState(data: unknown, unused: string, url?: string | URL | null): void; replaceState?(data: unknown, unused: string, url?: string | URL | null): void }
export interface MasterMenuRegistration { label: string; user: number; group?: string }
interface Registration { manifest: MicroAppManifest; module: MicroAppModule; host: HTMLElement; menu: MasterMenuRegistration; instance?: SandboxInstance; snapshot?: unknown }
export class MasterKernel {
  private readonly registrations = new Map<string, Registration>(); private current?: Registration; private currentPath?: string;
  constructor(private readonly runtime: SandboxRuntime, private readonly history: HistoryAdapter, private readonly canAccess: (permission?: string) => boolean, private readonly renderFallback: (appId: string, error: Error) => void = () => {}) {}
  register(manifest: MicroAppManifest, module: MicroAppModule, host: HTMLElement, menu: MasterMenuRegistration): void { if (this.registrations.has(manifest.id)) throw new Error(`MicroApp "${manifest.id}" is already registered`); this.registrations.set(manifest.id, { manifest, module, host, menu }); }
  get menu() { return [...this.registrations.values()].flatMap((registration) => registration.manifest.routes.map((route) => ({ appId: registration.manifest.id, path: route.path, label: registration.menu.label, group: registration.menu.group, user: registration.menu.user, visible: this.canAccess(route.permission) }))).sort((a, b) => a.user - b.user); }
  get breadcrumbs(): string[] { if (!this.current || !this.currentPath) return []; const route = this.current.manifest.routes.find((item) => item.path === this.currentPath); return route ? [this.current.menu.label, route.title] : []; }
  resolve(path: string): { registration: Registration; route: MicroAppManifest["routes"][number] } | undefined { let match: { registration: Registration; route: MicroAppManifest["routes"][number] } | undefined; for (const registration of this.registrations.values()) for (const route of registration.manifest.routes) if (path === route.path || path.startsWith(`${route.path}/`)) if (!match || route.path.length > match.route.path.length) match = { registration, route }; return match; }
  async navigate(path: string, options: { history?: "push" | "replace" | "none" } = {}): Promise<void> {
    const resolved = this.resolve(path); if (!resolved) { const error = new Error(`No registered MicroApp route for "${path}"`); this.renderFallback("master", error); throw error; }
    const { registration, route } = resolved; if (route.redirectTo) return this.navigate(route.redirectTo, { history: "replace" }); if (!this.canAccess(route.permission)) throw new Error(`Access denied for route "${path}"`);
    if (this.current === registration && this.currentPath === path && registration.instance?.state === "active") return;
    try {
      if (!registration.instance) { registration.instance = await this.runtime.mount(registration.manifest, registration.module, registration.host); if (registration.snapshot !== undefined) { await registration.instance.restore(registration.snapshot); registration.snapshot = undefined; } }
      if (registration.instance.state === "suspended") await registration.instance.resume();
      else if (registration.instance.state !== "active") await registration.instance.activate();
      const previous = this.current;
      if (previous && previous !== registration && previous.instance?.state === "active") await this.deactivate(previous);
      this.current = registration; this.currentPath = path;
      const history = options.history ?? "push"; if (history === "push") this.history.pushState(null, "", path); else if (history === "replace") this.history.replaceState?.(null, "", path);
    } catch (error) { const normalized = error instanceof Error ? error : new Error(String(error)); this.renderFallback(registration.manifest.id, normalized); throw normalized; }
  }
  private async deactivate(registration: Registration): Promise<void> {
    const policy = registration.manifest.cachePolicy ?? "retain";
    if (!registration.instance) return;
    if (policy === "retain-runtime") { await registration.instance.suspend(); return; }
    await registration.instance.deactivate();
    if (policy === "snapshot-state") registration.snapshot = await registration.instance.snapshot();
    if (policy === "unmount" || policy === "snapshot-state") { await registration.instance.unmount(); registration.instance = undefined; }
  }
}
