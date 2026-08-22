import { describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { createSandboxedApplicationLoader, toRuntimeManifest, VerifiedRemotePageLoader } from "./adapters.js";

const manifest: IntegratedMicroAppManifest = {
  manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react",
  entry: "https://cdn.example.com/users.js", routes: [{ path: "/users", title: "Users" }], capabilities: [{ name: "events.publish", version: "1.0" }],
  events: { publish: [{ topic: "user.changed", version: "1.0", payloadSchema: { type: "object" } }] }, state: { write: ["users"] }, isolation: { mode: "shadow-dom" }, cachePolicy: "unmount"
};

const sri = async (text: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-384", new TextEncoder().encode(text)));
  let binary = ""; for (const byte of digest) binary += String.fromCharCode(byte);
  return `sha384-${btoa(binary)}`;
};

describe("runtime production adapters", () => {
  it("converts integrated manifests without dropping governed contracts", () => {
    expect(toRuntimeManifest(manifest)).toEqual(expect.objectContaining({
      id: "users", capabilities: ["events.publish"], events: { publish: ["user.changed"], subscribe: undefined }, state: { write: ["users"] }, isolation: "shadow-dom", cachePolicy: "unmount"
    }));
  });

  it("loads applications through the integrated loader and mounts through the sandbox", async () => {
    const module = { mount: vi.fn(), unmount: vi.fn() };
    const integrated = { load: vi.fn(async () => module) };
    const sandboxInstance = { state: "mounted", activate: vi.fn(), deactivate: vi.fn(), suspend: vi.fn(), resume: vi.fn(), snapshot: vi.fn(), restore: vi.fn(), unmount: vi.fn() };
    const sandbox = { mount: vi.fn(async () => sandboxInstance) };
    const loader = createSandboxedApplicationLoader(integrated, sandbox as never);
    const wrapped = await loader.load(manifest, new AbortController().signal);
    const target = {} as HTMLElement;

    await wrapped.mount({ appId: "users", instanceId: "users-1", target } as never);
    await wrapped.activate?.(); await wrapped.deactivate?.(); await wrapped.unmount();

    expect(integrated.load).toHaveBeenCalledWith(manifest, expect.any(AbortSignal));
    expect(sandbox.mount).toHaveBeenCalledWith(expect.objectContaining({ id: "users" }), module, target, "users-1");
    expect(sandboxInstance.activate).toHaveBeenCalledOnce();
    expect(sandboxInstance.deactivate).toHaveBeenCalledOnce();
    expect(sandboxInstance.unmount).toHaveBeenCalledOnce();
  });

  it("fetches and verifies each remote page resource once and removes projected styles", async () => {
    const script = "export default page"; const css = ".page{color:red}";
    const scriptIntegrity = await sri(script); const styleIntegrity = await sri(css);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => new Response(String(input).endsWith(".css") ? css : script));
    const page = { mount: vi.fn(), unmount: vi.fn() };
    const importModule = vi.fn(async () => page);
    const removeStyles = vi.fn(); const projectStyles = vi.fn(() => removeStyles);
    const loader = new VerifiedRemotePageLoader({ allowedOrigins: ["https://cdn.example.com"], fetcher: fetcher as typeof fetch, importModule, projectStyles });
    const entry = { type: "remote-page" as const, script: "https://cdn.example.com/page.js", styles: ["https://cdn.example.com/page.css"], integrity: { script: scriptIntegrity, styles: { "https://cdn.example.com/page.css": styleIntegrity } } };

    const loaded = await loader.load(entry);
    await loaded.mount({ target: {} as HTMLElement } as never);
    await loaded.unmount();

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(importModule).toHaveBeenCalledWith(expect.objectContaining({ url: entry.script, bytes: expect.any(Uint8Array), exportName: "default" }));
    expect(projectStyles).toHaveBeenCalledOnce();
    expect(page.mount).toHaveBeenCalledOnce();
    expect(page.unmount).toHaveBeenCalledOnce();
    expect(removeStyles).toHaveBeenCalledOnce();
  });

  it("rejects disallowed origins and altered remote page bytes", async () => {
    const loader = new VerifiedRemotePageLoader({ allowedOrigins: ["https://cdn.example.com"], fetcher: vi.fn(async () => new Response("altered")) as typeof fetch, importModule: vi.fn() });
    await expect(loader.load({ type: "remote-page", script: "https://evil.example.com/page.js", integrity: { script: "sha384-invalid" } })).rejects.toThrow("origin");
    await expect(loader.load({ type: "remote-page", script: "https://cdn.example.com/page.js", integrity: { script: "sha384-invalid" } })).rejects.toThrow("integrity");
  });
});
