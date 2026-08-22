import { afterEach, describe, expect, it, vi } from "vitest";
import { loadFederatedMicroApp } from "./module-federation.js";

const module = { mount: vi.fn(), unmount: vi.fn() };

function container() {
  return {
    init: vi.fn(async () => undefined),
    get: vi.fn(async (request: string) => {
      expect(request).toBe("./microapp");
      return () => ({ default: module });
    })
  };
}

afterEach(() => {
  delete (globalThis as Record<string, unknown>).users;
});

describe("loadFederatedMicroApp", () => {
  it("loads an ESM federation container and initializes its share scope", async () => {
    const remote = container();
    const shareScope = { react: { version: "19.0.0" } };
    const loaded = await loadFederatedMicroApp({
      remoteName: "users",
      remoteEntry: "https://cdn.example.com/remoteEntry.js",
      remoteType: "module",
      exposedModule: "./microapp",
      shareScope: "default"
    }, {
      importer: vi.fn(async () => ({ default: remote })),
      shareScopeProvider: vi.fn(async () => shareScope)
    }, new AbortController().signal);

    expect(loaded).toBe(module);
    expect(remote.init).toHaveBeenCalledWith(shareScope);
  });

  it("loads a script federation container from the global scope", async () => {
    const remote = container();
    const scriptLoader = vi.fn(async () => {
      (globalThis as Record<string, unknown>).users = remote;
    });
    const loaded = await loadFederatedMicroApp({
      remoteName: "users",
      remoteEntry: "https://cdn.example.com/remoteEntry.js",
      remoteType: "script",
      exposedModule: "./microapp",
      shareScope: "default",
      integrity: { algorithm: "sha384", digest: "YWJjZA==" }
    }, {
      importer: vi.fn(),
      scriptLoader,
      shareScopeProvider: vi.fn(async () => ({}))
    }, new AbortController().signal);

    expect(loaded).toBe(module);
    expect(scriptLoader).toHaveBeenCalledWith(
      "https://cdn.example.com/remoteEntry.js",
      "users",
      { algorithm: "sha384", digest: "YWJjZA==" },
      expect.any(AbortSignal)
    );
  });

  it("rejects exports that do not implement the Camille lifecycle", async () => {
    await expect(loadFederatedMicroApp({
      remoteName: "users",
      remoteEntry: "https://cdn.example.com/remoteEntry.js",
      remoteType: "module",
      exposedModule: "./microapp",
      shareScope: "default"
    }, {
      importer: vi.fn(async () => ({ default: { init: vi.fn(), get: vi.fn(async () => () => ({ default: {} })) } })),
      shareScopeProvider: vi.fn(async () => ({}))
    }, new AbortController().signal)).rejects.toThrow("MicroAppModule");
  });
});