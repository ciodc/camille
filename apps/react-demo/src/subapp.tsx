import { createRoot, type Root } from "react-dom/client"; import type { ReactNode } from "react"; import type { MicroAppModule, MicroAppMountContext } from "@camille/bridge-core";
export function createReactSubApp(renderBusinessUI: (context: MicroAppMountContext) => ReactNode): MicroAppModule {
  let root: Root | undefined;
  return {
    mount(context) { if (root) throw new Error("React sub-app is already mounted"); root = createRoot(context.target); root.render(renderBusinessUI(context)); context.cleanup.add(() => { root?.unmount(); root = undefined; }); },
    unmount() { root?.unmount(); root = undefined; }
  };
}
