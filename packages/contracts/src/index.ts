import type { CleanupRegistry } from "@camille/bridge-core";
export type { CleanupRegistry, HostBridge, MicroAppInstanceIdentity, MicroAppModule, EmbeddedRouteState } from "@camille/bridge-core";

export interface PageMountContext {
  appId: string;
  instanceId: string;
  route: string;
  target: HTMLElement;
  signal: AbortSignal;
  cleanup: CleanupRegistry;
}

export interface RemotePageModule {
  mount(context: PageMountContext): void | Promise<void>;
  unmount(): void | Promise<void>;
  activate?(): void | Promise<void>;
  deactivate?(): void | Promise<void>;
  snapshot?(): unknown | Promise<unknown>;
  restore?(state: unknown): void | Promise<void>;
}
