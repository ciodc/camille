import { describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { IframeMicroAppModule } from "./platform-runtime.js";
import { IntegratedModuleLoader } from "./integrated-loader.js";

const base: IntegratedMicroAppManifest = {
  manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0",
  framework: "react", entry: "@camille/users/integrated", routes: [{ path: "/users", title: "Users" }], capabilities: []
};
const module = { mount: vi.fn(), unmount: vi.fn() };

describe("IntegratedModuleLoader", () => {
  it("keeps package specifiers on the local adapter path", async () => {
    const local = { load: vi.fn(async () => module) }; const remote = { load: vi.fn(async () => module) };
    await new IntegratedModuleLoader(local, remote).load(base);
    expect(local.load).toHaveBeenCalledWith(base, undefined); expect(remote.load).not.toHaveBeenCalled();
  });

  it("routes HTML and absolute HTTPS entries to the remote loader", async () => {
    const local = { load: vi.fn(async () => module) }; const remote = { load: vi.fn(async () => module) }; const loader = new IntegratedModuleLoader(local, remote);
    await loader.load({ ...base, entry: "https://cdn.example.com/users/index.html", entryType: "html" });
    await loader.load({ ...base, entry: "https://cdn.example.com/users.js" });
    expect(remote.load).toHaveBeenCalledTimes(2); expect(local.load).not.toHaveBeenCalled();
  });

  it("creates iframe modules without evaluating remote code in the host", async () => {
    const local = { load: vi.fn(async () => module) }; const remote = { load: vi.fn(async () => module) };
    const loaded = await new IntegratedModuleLoader(local, remote).load({ ...base, entry: "https://legacy.example.com/app/", isolation: { mode: "iframe", sandbox: ["allow-scripts"] } });
    expect(loaded).toBeInstanceOf(IframeMicroAppModule); expect(local.load).not.toHaveBeenCalled(); expect(remote.load).not.toHaveBeenCalled();
  });

  it("rejects strict shared dependency conflicts before remote loading", async () => {
    const local = { load: vi.fn(async () => module) }; const remote = { load: vi.fn(async () => module) };
    const loader = new IntegratedModuleLoader(local, remote, { hostSharedDependencies: { react: "18.3.0" } });
    await expect(loader.load({ ...base, entry: "https://cdn.example.com/users.js", sharedDependencies: { react: { requiredVersion: "^19", strictVersion: true, fallback: "reject" } } })).rejects.toThrow("react");
    expect(remote.load).not.toHaveBeenCalled();
  });
});
