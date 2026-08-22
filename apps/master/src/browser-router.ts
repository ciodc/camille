export interface BrowserWindowAdapter {
  location: { pathname: string };
  history: { pushState(data: unknown, unused: string, url?: string | URL | null): void; replaceState(data: unknown, unused: string, url?: string | URL | null): void };
  addEventListener(name: "popstate", listener: () => void): void;
  removeEventListener(name: "popstate", listener: () => void): void;
}
export type RouteNavigation = (path: string, options: { history: "push" | "replace" | "none" }) => void | Promise<void>;
export class BrowserRouterAdapter {
  private started = false;
  private readonly onPopState = () => { void this.navigate(this.window.location.pathname, { history: "none" }); };
  constructor(private readonly window: BrowserWindowAdapter, private readonly navigate: RouteNavigation) {}
  async start(): Promise<void> { if (this.started) return; this.started = true; this.window.addEventListener("popstate", this.onPopState); await this.navigate(this.window.location.pathname, { history: "none" }); }
  stop(): void { if (!this.started) return; this.started = false; this.window.removeEventListener("popstate", this.onPopState); }
  async go(path: string, replace = false): Promise<void> { await this.navigate(path, { history: "none" }); if (replace) this.window.history.replaceState(null, "", path); else this.window.history.pushState(null, "", path); }
}
