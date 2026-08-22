import { createApp, type App, type Component } from "vue"; import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
export function createVueSubApp(createBusinessUI: (context: MicroAppMountContext) => Component): MicroAppModule {
  let app: App | undefined;
  return {
    mount(context) { if (app) throw new Error("Vue sub-app is already mounted"); app = createApp(createBusinessUI(context)); app.mount(context.target); context.cleanup.add(() => { app?.unmount(); app = undefined; }); },
    unmount() { app?.unmount(); app = undefined; }
  };
}
