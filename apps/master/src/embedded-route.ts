import type { EmbeddedRouteState, MicroAppInstanceIdentity } from "@camille/bridge-core";
import type { RouteCapabilityDependencies } from "@camille/capability-manager";

export interface EmbeddedRouteWindow {
  location: { pathname: string; search: string; hash: string };
}

export class MasterEmbeddedRoute implements RouteCapabilityDependencies {
  private readonly listeners = new Set<(route: EmbeddedRouteState) => void>();
  private navigate?: (path: string, replace: boolean) => Promise<void>;
  constructor(private readonly window: EmbeddedRouteWindow) {}

  bind(navigate: (path: string, replace: boolean) => Promise<void>): void { this.navigate = navigate; }
  current(_identity: MicroAppInstanceIdentity): EmbeddedRouteState {
    return {
      path: this.window.location.pathname,
      query: Object.fromEntries(new URLSearchParams(this.window.location.search)),
      hash: this.window.location.hash.replace(/^#/, "") || undefined
    };
  }
  async replace(_identity: MicroAppInstanceIdentity, route: EmbeddedRouteState): Promise<void> {
    if (!this.navigate) throw new Error("Embedded route bridge is not bound to the master router");
    const query = route.query ? `?${new URLSearchParams(route.query).toString()}` : "";
    const hash = route.hash ? `#${route.hash}` : "";
    await this.navigate(`${route.path}${query}${hash}`, true);
  }
  subscribe(_identity: MicroAppInstanceIdentity, listener: (route: EmbeddedRouteState) => void): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  publish(path: string): void {
    const url = new URL(path, "https://camille.local");
    const route: EmbeddedRouteState = { path: url.pathname, query: Object.fromEntries(url.searchParams), hash: url.hash.replace(/^#/, "") || undefined };
    for (const listener of this.listeners) listener(route);
  }
}
