import { describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { PermissionEngine } from "@camille/permission-engine";
import { createCamille, type RemotePageManifest, type RuntimeDiagnostic } from "./index.js";

const target = {} as HTMLElement;
const appManifest = (overrides: Partial<IntegratedMicroAppManifest> = {}): IntegratedMicroAppManifest => ({
  manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0",
  framework: "react", entry: "https://cdn.example.com/users.js", routes: [{ path: "/users", title: "Users", permission: "users.read" }],
  capabilities: [], permissions: ["users.read"], allowedOrigins: ["https://cdn.example.com"], integrity: { algorithm: "sha384", digest: "abc" }, ...overrides
});
const pageManifest = (): RemotePageManifest => ({
  id: "payments", version: "1.0.0", route: "/payments", permission: "payments.read",
  entry: { type: "remote-page", script: "https://cdn.example.com/payments.js", integrity: { script: "sha384-abc" } }
});

describe("ApplicationController", () => {
  it("loads a remote application manifest and mounts the loaded module", async () => {
    const manifestLoader = { load: vi.fn(async () => appManifest()) };
    const module = { mount: vi.fn(), unmount: vi.fn(), activate: vi.fn(), deactivate: vi.fn() };
    const moduleLoader = { load: vi.fn(async () => module) };
    const camille = createCamille({ permissions: { permissions: ["users.read"] }, manifestLoader, moduleLoader, target: () => target });

    await camille.registerApp("https://cdn.example.com/users.manifest.json");
    await camille.navigate("/users");

    expect(manifestLoader.load).toHaveBeenCalledOnce();
    expect(moduleLoader.load).toHaveBeenCalledWith(expect.objectContaining({ id: "users" }), expect.any(AbortSignal));
    expect(module.mount).toHaveBeenCalledWith(expect.objectContaining({ appId: "users", route: "/users", target }));
    expect(module.activate).toHaveBeenCalledOnce();
  });

  it("loads a remote page manifest and its verified page module", async () => {
    const remote = pageManifest();
    const pageManifestLoader = { load: vi.fn(async () => remote) };
    const module = { mount: vi.fn(), unmount: vi.fn() };
    const pageLoader = { load: vi.fn(async () => module) };
    const camille = createCamille({ permissions: { permissions: ["payments.read"] }, pageManifestLoader, pageLoader });

    await camille.registerPage({ route: "/payments", manifest: "https://cdn.example.com/payments.manifest.json" });
    await camille.mount("/payments", target);

    expect(pageManifestLoader.load).toHaveBeenCalledOnce();
    expect(pageLoader.load).toHaveBeenCalledWith(remote.entry, expect.any(AbortSignal));
    expect(module.mount).toHaveBeenCalledWith(expect.objectContaining({ appId: "payments", route: "/payments", target }));
  });

  it("fails closed when remote loading is not configured", async () => {
    const camille = createCamille();
    await expect(camille.registerApp("https://cdn.example.com/users.manifest.json")).rejects.toThrow("MANIFEST_LOADER_UNCONFIGURED");
    await expect(camille.registerPage({ route: "/payments", manifest: "https://cdn.example.com/payments.manifest.json" })).rejects.toThrow("PAGE_MANIFEST_LOADER_UNCONFIGURED");
    await expect(camille.registerPage({ route: "/payments", entry: pageManifest().entry })).rejects.toThrow("PAGE_LOADER_UNCONFIGURED");
  });

  it("suppresses router echoes and mounts a route only once", async () => {
    let listener: ((path: string) => void) | undefined;
    const mount = vi.fn();
    const router = { onChange: (next: (path: string) => void) => { listener = next; return vi.fn(); }, navigate: vi.fn(async (path: string) => listener?.(path)) };
    const camille = createCamille({ router, target: () => target });
    await camille.registerPage({ id: "users", route: "/users", mount, unmount: vi.fn() });

    await camille.navigate("/users");
    await Promise.resolve();

    expect(router.navigate).toHaveBeenCalledOnce();
    expect(mount).toHaveBeenCalledOnce();
  });

  it("cleans the previous instance before explicitly remounting a route", async () => {
    const user: string[] = [];
    const camille = createCamille();
    await camille.registerPage({ route: "/users", mount: () => { user.push("mount"); }, unmount: () => { user.push("unmount"); } });

    await camille.mount("/users", target);
    await camille.mount("/users", target);

    expect(user).toEqual(["mount", "unmount", "mount"]);
  });

  it("runs unmount and registered cleanups even when deactivate fails", async () => {
    const diagnostics: RuntimeDiagnostic[] = [];
    const unmount = vi.fn(); const cleanup = vi.fn();
    const module = { mount: vi.fn((context: { cleanup: { add(fn: () => void): void } }) => context.cleanup.add(cleanup)), activate: vi.fn(), deactivate: vi.fn(() => { throw new Error("deactivate failed"); }), unmount };
    const camille = createCamille({ permissions: { permissions: ["users.read"] }, moduleLoader: { load: async () => module }, diagnostics: (diagnostic) => diagnostics.push(diagnostic) });
    await camille.registerApp(appManifest());
    await camille.mount("/users", target);

    await camille.leave("/users");

    expect(unmount).toHaveBeenCalledOnce();
    expect(cleanup).toHaveBeenCalledOnce();
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "LIFECYCLE_CLEANUP_FAILED", stage: "cleanup" }));
  });

  it("cancels an obsolete load before activating the latest navigation", async () => {
    let release: (() => void) | undefined;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    const users = { mount: vi.fn(), unmount: vi.fn() }; const admin = { mount: vi.fn(), unmount: vi.fn() };
    const camille = createCamille({ permissions: { permissions: ["users.read"] }, target: () => target, moduleLoader: { load: async (manifest, signal) => {
      if (manifest.id === "users") { await Promise.race([slow, new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }))]); return users; }
      return admin;
    } } });
    await camille.registerApp(appManifest());
    await camille.registerApp(appManifest({ id: "admin", entry: "https://cdn.example.com/admin.js", routes: [{ path: "/admin", title: "Admin" }] }));

    const obsolete = camille.navigate("/users");
    const latest = camille.navigate("/admin");
    release?.();

    await expect(obsolete).rejects.toThrow("superseded");
    await latest;
    expect(users.mount).not.toHaveBeenCalled();
    expect(admin.mount).toHaveBeenCalledOnce();
  });

  it("cleans a partial mount failure and allows a successful retry", async () => {
    const unmount = vi.fn(); let attempts = 0;
    const module = { mount: vi.fn(() => { attempts++; if (attempts === 1) throw new Error("partial mount"); }), unmount };
    const camille = createCamille({ permissions: { permissions: ["users.read"] }, moduleLoader: { load: async () => module } });
    await camille.registerApp(appManifest());

    await expect(camille.mount("/users", target)).rejects.toThrow("partial mount");
    await camille.mount("/users", target);

    expect(module.mount).toHaveBeenCalledTimes(2);
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(camille.getInstanceState("users")).toBe("active");
  });

  it.each([
    ["unmount", "unmount"], ["retain", "deactivate"], ["retain-dom", "deactivate"], ["retain-runtime", "suspend"], ["snapshot-state", "snapshot"]
  ] as const)("applies the %s cache policy across route changes", async (cachePolicy, transition) => {
    const module = { mount: vi.fn(), activate: vi.fn(), deactivate: vi.fn(), suspend: vi.fn(), resume: vi.fn(), snapshot: vi.fn(() => ({ selected: 7 })), restore: vi.fn(), unmount: vi.fn() };
    const loader = { load: vi.fn(async () => module) };
    const camille = createCamille({ permissions: { permissions: ["users.read"] }, moduleLoader: loader });
    await camille.registerApp(appManifest({ cachePolicy }));
    await camille.registerPage({ route: "/other" });

    await camille.mount("/users", target);
    await camille.mount("/other", target);
    await camille.mount("/users", target);

    expect(module[transition]).toHaveBeenCalled();
    expect(loader.load).toHaveBeenCalledTimes(cachePolicy === "unmount" || cachePolicy === "snapshot-state" ? 2 : 1);
    if (cachePolicy === "retain-runtime") expect(module.resume).toHaveBeenCalledOnce();
    if (cachePolicy === "snapshot-state") expect(module.restore).toHaveBeenCalledWith({ selected: 7 });
  });

  it("revokes an active instance when permissions change", async () => {
    const unmount = vi.fn();
    const camille = createCamille({ permissions: { permissions: ["users.read"] } });
    await camille.registerPage({ id: "users", route: "/users", permission: "users.read", unmount });
    await camille.mount("/users", target);

    await camille.updatePermissions({ permissions: [] });

    expect(unmount).toHaveBeenCalledOnce();
    expect(camille.getInstanceState("users")).toBe("destroyed");
  });

  it("destroys instances and owned subscriptions idempotently", async () => {
    const removeRouteListener = vi.fn(); const removePermissionListener = vi.fn(); const unmount = vi.fn();
    const permissions = new PermissionEngine({ permissions: [] });
    vi.spyOn(permissions, "onChange").mockReturnValue(removePermissionListener);
    const router = { navigate: vi.fn(), onChange: vi.fn(() => removeRouteListener) };
    const camille = createCamille({ permissions, router });
    await camille.registerPage({ route: "/users", unmount });
    await camille.mount("/users", target);

    await camille.destroy();
    await camille.destroy();

    expect(unmount).toHaveBeenCalledOnce();
    expect(removeRouteListener).toHaveBeenCalledOnce();
    expect(removePermissionListener).toHaveBeenCalledOnce();
    await expect(camille.mount("/users", target)).rejects.toThrow("RUNTIME_DESTROYED");
  });

  it("rejects remote pages with extra routes or missing stylesheet integrity", async () => {
    const camille = createCamille({ pageLoader: { load: async () => ({ mount: () => undefined, unmount: () => undefined }) } });
    await expect(camille.registerPage({ route: "/one", manifest: { id: "bad", route: "/one", entry: { type: "remote-page", script: "https://cdn/app.js", styles: ["https://cdn/app.css"], integrity: { script: "sha384-x" } }, routes: [{ path: "/one" }, { path: "/two" }] } })).rejects.toThrow("REMOTE_PAGE_ROUTE_COUNT");
    await expect(camille.registerPage({ route: "/one", entry: { type: "remote-page", script: "https://cdn/app.js", styles: ["https://cdn/app.css"], integrity: { script: "sha384-x" } } })).rejects.toThrow("REMOTE_PAGE_STYLE_INTEGRITY");
  });
});
