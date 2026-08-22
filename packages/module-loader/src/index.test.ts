// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IntegratedMicroAppManifest } from "@camille/schema-core";
import { installBrowserModuleIntegrity, RemoteManifestLoader, RemoteModuleLoader } from "./index.js";

const manifest = (overrides: Partial<IntegratedMicroAppManifest> = {}): IntegratedMicroAppManifest => ({
  manifestVersion: "1.0.0",
  id: "users",
  version: "1.0.0",
  runtimeRange: ">=1.0.0 <2.0.0",
  framework: "react",
  entry: "https://cdn.example.com/users.js",
  routes: [{ path: "/users", title: "Users" }],
  capabilities: [],
  allowedOrigins: ["https://cdn.example.com"],
  integrity: { algorithm: "sha256", digest: "YWJjZA==" },
  ...overrides
});
const htmlManifest = (overrides: Partial<IntegratedMicroAppManifest> = {}): IntegratedMicroAppManifest => manifest({
  entry: "https://cdn.example.com/users/index.html",
  entryType: "html",
  federation: {
    remoteName: "users",
    exposedModule: "./microapp",
    remoteType: "script",
    integrity: { algorithm: "sha384", digest: "ZWZnaA==" }
  },
  ...overrides
});
const module = { mount: vi.fn(), unmount: vi.fn() };
const bytes = () => new TextEncoder().encode("export default {}").buffer as ArrayBuffer;
const source = vi.fn(async (url: string) => ({ url, bytes: bytes() }));

afterEach(() => {
  delete (globalThis as Record<string, unknown>).users;
});

describe("RemoteModuleLoader", () => {
  it("loads an allowed, compatible, integrity-verified module and caches it", async () => {
    const importer = vi.fn(async () => ({ default: module }));
    const telemetry = vi.fn();
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: source, telemetry });
    expect(await loader.load(manifest())).toBe(module);
    expect(await loader.load(manifest())).toBe(module);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(telemetry).toHaveBeenCalledWith("module.load.success", expect.objectContaining({ appId: "users" }));
  });

  it("rejects origins, incompatible runtimes, integrity failures, and invalid exports", async () => {
    const importer = vi.fn(async () => ({ default: module }));
    const base = { runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: source };
    await expect(new RemoteModuleLoader(base).load(manifest({ allowedOrigins: ["https://other.example.com"] }))).rejects.toThrow("origin");
    await expect(new RemoteModuleLoader(base).load(manifest({ runtimeRange: ">=2.0.0 <3.0.0" }))).rejects.toThrow("runtime");
    await expect(new RemoteModuleLoader({ ...base, supportedCapabilities: { navigation: ["2.0"] } }).load(manifest({ capabilities: [{ name: "navigation", version: "1.0" }] }))).rejects.toThrow("capability version");
    await expect(new RemoteModuleLoader({ ...base, sourceLoader: vi.fn(async () => { throw new Error("Remote module integrity verification failed"); }) }).load(manifest())).rejects.toThrow("integrity");
    const invalidImporter = vi.fn(async () => ({ default: {} }));
    await expect(new RemoteModuleLoader({ ...base, importer: invalidImporter, verifiedImporter: invalidImporter }).load(manifest())).rejects.toThrow("MicroAppModule");
  });

  it("retries bounded transient failures", async () => {
    const importer = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ default: module });
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: source, retries: 1 });
    expect(await loader.load(manifest())).toBe(module);
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it("times out importers that do not observe abort and reports retry exhaustion", async () => {
    const hangingImporter = () => new Promise<unknown>(() => {});
    const hanging = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer: hangingImporter, verifiedImporter: hangingImporter, verifyIntegrity: vi.fn(async () => true), sourceLoader: source, timeoutMs: 5 });
    await expect(hanging.load(manifest())).rejects.toThrow("timeout");
    const importer = vi.fn(async () => { throw new Error("offline"); });
    await expect(new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: source, retries: 2 }).load(manifest())).rejects.toThrow("offline");
    expect(importer).toHaveBeenCalledTimes(3);
  });

  it("bounds the manifest response by size and declared type", async () => {
    const options = { allowedOrigins: ["https://cdn.example.com"], validate: (input: unknown) => ({ ok: true as const, value: input as never }) };
    const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

    const oversized = new RemoteManifestLoader({ ...options, fetcher: async () => json({ padding: "x".repeat(4096) }), maxBytes: 512 });
    await expect(oversized.load("https://cdn.example.com/manifest.json")).rejects.toThrow("exceeds the 512 byte limit");

    const wrongType = new RemoteManifestLoader({ ...options, fetcher: async () => new Response("{}", { headers: { "content-type": "text/html" } }) });
    await expect(wrongType.load("https://cdn.example.com/manifest.json")).rejects.toThrow("unsupported content type");
  });

  it("installs integrity before importing the original entry URL", async () => {
    const importer = vi.fn(async () => ({ default: module }));
    const fetcher = vi.fn(async () => new Response("export default {}"));
    const verified = vi.fn(async (url: string) => ({ url, bytes: bytes() }));
    const installModuleIntegrity = vi.fn(async () => undefined);
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: verified, fetcher, installModuleIntegrity });
    expect(await loader.load(manifest())).toBe(module);
    expect(verified).toHaveBeenCalledTimes(1);
    expect(installModuleIntegrity).toHaveBeenCalledWith({ "https://cdn.example.com/users.js": "sha256-YWJjZA==" });
    expect(importer).toHaveBeenCalledWith("https://cdn.example.com/users.js", expect.any(AbortSignal));
  });

  it("intersects the manifest origin allowlist with the host allowlist", async () => {
    const importer = vi.fn(async () => ({ default: module }));
    const base = { runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity: vi.fn(async () => true), sourceLoader: source };
    // The manifest declares cdn.example.com; the host permits only its own CDN.
    await expect(new RemoteModuleLoader({ ...base, allowedOrigins: ["https://trusted.example.com"] }).load(manifest())).rejects.toThrow("origin is not allowed");
    await expect(new RemoteModuleLoader({ ...base, allowedOrigins: ["https://cdn.example.com"] }).load(manifest())).resolves.toBe(module);
  });

  it("discovers a federation remote from HTML and returns a Camille module", async () => {
    const remote = {
      init: vi.fn(async () => undefined),
      get: vi.fn(async () => () => ({ default: module }))
    };
    const scriptLoader = vi.fn(async () => {
      (globalThis as Record<string, unknown>).users = remote;
    });
    const verifyIntegrity = vi.fn(async () => true);
    const fetcher = vi.fn(async () => new Response(`<!doctype html><html><head>
      <link rel="stylesheet" href="./assets/users.css">
      <script src="./assets/remoteEntry.js" data-camille-federation="users" integrity="sha384-ZWZnaA=="></script>
    </head><body></body></html>`, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }));
    const loader = new RemoteModuleLoader({
      runtimeVersion: "1.4.0",
      importer: vi.fn(),
      verifyIntegrity,
      fetcher,
      scriptLoader,
      shareScopeProvider: vi.fn(async () => ({}))
    });

    const loaded = await loader.load(htmlManifest());
    expect(loaded).not.toBe(module);
    expect(typeof loaded.mount).toBe("function");
    expect(remote.get).toHaveBeenCalledWith("./microapp");
    expect(verifyIntegrity).toHaveBeenNthCalledWith(1, "https://cdn.example.com/users/index.html", expect.any(Object), expect.any(AbortSignal));
    expect(verifyIntegrity).toHaveBeenNthCalledWith(2, "https://cdn.example.com/users/assets/remoteEntry.js", expect.any(Object), expect.any(AbortSignal));
    expect(scriptLoader).toHaveBeenCalledTimes(1);
    expect(await loader.load(htmlManifest())).toBe(loaded);
  });

  it("loads an ESM federation container through native graph integrity", async () => {
    const chunkIntegrity = { algorithm: "sha384" as const, digest: "aWprbA==" };
    const remote = {
      init: vi.fn(async () => undefined),
      get: vi.fn(async () => () => ({ default: module }))
    };
    const importer = vi.fn(async () => ({ default: remote }));
    const verifyIntegrity = vi.fn(async () => true);
    const installModuleIntegrity = vi.fn(async () => undefined);
    const sources: Record<string, string> = {
      "https://cdn.example.com/users/assets/remoteEntry.js": 'import "./container-chunk.js"; export default {};',
      "https://cdn.example.com/users/assets/container-chunk.js": "export const value = 1;"
    };
    const sourceLoader = vi.fn(async (url: string) => ({ url, bytes: new TextEncoder().encode(sources[url]!).buffer as ArrayBuffer }));
    const fetcher = vi.fn(async () => new Response(`
      <script type="module" src="./assets/remoteEntry.js" data-camille-federation="users" integrity="sha384-ZWZnaA=="></script>
    `, { status: 200, headers: { "content-type": "text/html" } }));
    const federation = {
      remoteName: "users",
      exposedModule: "./microapp" as const,
      remoteType: "module" as const,
      integrity: { algorithm: "sha384" as const, digest: "ZWZnaA==" },
      moduleIntegrity: { "./container-chunk.js": chunkIntegrity }
    };
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer, verifiedImporter: importer, verifyIntegrity, sourceLoader, installModuleIntegrity, fetcher, shareScopeProvider: vi.fn(async () => ({})) });

    await expect(loader.load(htmlManifest({ federation }))).resolves.toBeDefined();
    expect(verifyIntegrity).toHaveBeenCalledTimes(1);
    expect(sourceLoader).toHaveBeenCalledTimes(2);
    expect(installModuleIntegrity).toHaveBeenCalledWith({
      "https://cdn.example.com/users/assets/remoteEntry.js": "sha384-ZWZnaA==",
      "https://cdn.example.com/users/assets/container-chunk.js": "sha384-aWprbA=="
    });
    expect(importer).toHaveBeenCalledWith("https://cdn.example.com/users/assets/remoteEntry.js", expect.any(AbortSignal));
  });

  it("retries ESM federation graph verification after a transient source failure", async () => {
    const remote = { init: vi.fn(), get: vi.fn(async () => () => ({ default: module })) };
    const sourceLoader = vi.fn()
      .mockRejectedValueOnce(new Error("temporary graph fetch failure"))
      .mockImplementation(async (url: string) => ({ url, bytes: bytes() }));
    const loader = new RemoteModuleLoader({
      runtimeVersion: "1.4.0",
      retries: 1,
      importer: vi.fn(async () => ({ default: remote })),
      verifiedImporter: vi.fn(async () => ({ default: remote })),
      verifyIntegrity: vi.fn(async () => true),
      sourceLoader,
      installModuleIntegrity: vi.fn(),
      fetcher: vi.fn(async () => new Response('<script type="module" src="./remoteEntry.js" data-camille-federation="users"></script>', { headers: { "content-type": "text/html" } }))
    });
    const federation = { remoteName: "users", exposedModule: "./microapp" as const, remoteType: "module" as const, integrity: { algorithm: "sha384" as const, digest: "ZWZnaA==" } };
    await expect(loader.load(htmlManifest({ federation }))).resolves.toBeDefined();
    expect(sourceLoader).toHaveBeenCalledTimes(2);
  });

  it("projects Vite development styles into the MicroApp shadow root", async () => {
    const sourceStyle = document.createElement("style");
    sourceStyle.dataset.viteDevId = "/src/styles.css";
    sourceStyle.textContent = ".user { color: blue; }";
    const styledModule = { ...module, bootstrap: vi.fn(), snapshot: vi.fn(() => ({ selected: "users" })), restore: vi.fn() };
    const remote = {
      init: vi.fn(),
      get: vi.fn(async () => async () => {
        document.head.appendChild(sourceStyle);
        return { default: styledModule };
      })
    };
    const importer = vi.fn(async () => ({ default: remote }));
    const loader = new RemoteModuleLoader({
      runtimeVersion: "1.4.0",
      importer,
      verifyIntegrity: vi.fn(async () => true),
      transportPolicy: { allowInsecureLoopback: true, integrity: "optional" },
      fetcher: vi.fn(async () => new Response('<script type="module" src="./remoteEntry.js" data-camille-federation="users"></script>', { headers: { "content-type": "text/html" } }))
    });
    const loaded = await loader.load(htmlManifest({
      entry: "http://127.0.0.1:5173/users/index.html",
      allowedOrigins: ["http://127.0.0.1:5173"],
      integrity: undefined,
      federation: { remoteName: "users", exposedModule: "./microapp", remoteType: "module" }
    }));
    const host = document.createElement("div");
    const shadowRoot = host.attachShadow({ mode: "open" });
    const target = document.createElement("div");
    shadowRoot.appendChild(target);
    await loaded.bootstrap?.();
    await loaded.mount({ target, shadowRoot } as never);
    expect(document.head.contains(sourceStyle)).toBe(false);
    expect(shadowRoot.querySelector('style[data-camille-vite-dev-id="/src/styles.css"]')?.textContent).toContain("blue");
    sourceStyle.textContent = ".user { color: green; }";
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shadowRoot.querySelector('style[data-camille-vite-dev-id="/src/styles.css"]')?.textContent).toContain("green");
    expect(await loaded.snapshot?.()).toEqual({ selected: "users" });
    await loaded.restore?.({ selected: "next" });
    expect(styledModule.bootstrap).toHaveBeenCalledTimes(1);
    expect(styledModule.restore).toHaveBeenCalledWith({ selected: "next" });
    await loaded.unmount();
    expect(shadowRoot.querySelector('[data-camille-vite-dev-id]')).toBeNull();
  });

  it("rejects HTML resources outside the manifest origin policy", async () => {
    const fetcher = vi.fn(async () => new Response(`
      <base href="https://evil.example/users/">
      <script src="remoteEntry.js" data-camille-federation="users" integrity="sha384-ZWZnaA=="></script>
    `, { status: 200, headers: { "content-type": "text/html" } }));
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer: vi.fn(), verifyIntegrity: vi.fn(async () => true), fetcher });
    await expect(loader.load(htmlManifest())).rejects.toThrow("base URL origin");
  });

  it("rejects manifest and HTML federation mismatches", async () => {
    const fetcher = vi.fn(async () => new Response(`
      <script src="remoteEntry.js" data-camille-federation="inventory" integrity="sha384-ZWZnaA=="></script>
    `, { status: 200, headers: { "content-type": "text/html" } }));
    const loader = new RemoteModuleLoader({ runtimeVersion: "1.4.0", importer: vi.fn(), verifyIntegrity: vi.fn(async () => true), fetcher });
    await expect(loader.load(htmlManifest())).rejects.toThrow("does not match");
  });
});

describe("RemoteManifestLoader", () => {
  it("loads only allowed and validated manifest JSON", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify(manifest()), { status: 200, headers: { "content-type": "application/json" } }));
    const loader = new RemoteManifestLoader({ allowedOrigins: ["https://catalog.example.com"], fetcher, validate: (input) => ({ ok: true, value: input as IntegratedMicroAppManifest }) });
    expect((await loader.load("https://catalog.example.com/users.json")).id).toBe("users");
    await expect(loader.load("https://evil.example/users.json")).rejects.toThrow("origin");
  });
});
describe("module cache bounds", () => {
  const loader = () => {
    const importer = vi.fn(async () => ({ default: module }));
    return new RemoteModuleLoader({
    runtimeVersion: "1.4.0",
    importer,
    verifiedImporter: importer,
    verifyIntegrity: vi.fn(async () => true),
    sourceLoader: source,
    maxCachedModules: 3
    });
  };

  it("evicts least-recently-used entries rather than growing without bound", async () => {
    const remote = loader();
    for (const version of ["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0"]) {
      await remote.load(manifest({ version }) as IntegratedMicroAppManifest);
    }
    expect(remote.cachedCount).toBe(3);
  });

  it("drops an application's entries on demand, so a rollback cannot reuse them", async () => {
    const remote = loader();
    await remote.load(manifest({ version: "1.0.0" }) as IntegratedMicroAppManifest);
    await remote.load(manifest({ version: "1.1.0" }) as IntegratedMicroAppManifest);
    expect(remote.invalidate("users")).toBe(2);
    expect(remote.cachedCount).toBe(0);
  });
});

describe("verified ESM execution", () => {
  const bytesOf = (code: string) => new TextEncoder().encode(code).buffer as ArrayBuffer;
  const base = (code: string) => {
    const importer = vi.fn(async () => ({ default: module }));
    return {
      runtimeVersion: "1.4.0",
      importer,
      verifiedImporter: importer,
      verifyIntegrity: vi.fn(async () => true),
      sourceLoader: vi.fn(async (url: string) => ({ url, bytes: bytesOf(code) }))
    };
  };

  it("refuses a code-split entry whose dependency is not covered by integrity metadata", async () => {
    const loader = new RemoteModuleLoader(base('import { rows } from "./chunk-abc.js";\nexport default {};'));
    await expect(loader.load(manifest())).rejects.toThrow(/not declared in moduleIntegrity/);
  });

  it("accepts a self-contained entry", async () => {
    const loader = new RemoteModuleLoader(base('export default { mount(){}, unmount(){} };'));
    await expect(loader.load(manifest())).resolves.toBe(module);
  });

  it("reloads the original entry after cache invalidation", async () => {
    const options = base('export default { mount(){}, unmount(){} };');
    const loader = new RemoteModuleLoader(options);
    await expect(loader.load(manifest())).resolves.toBe(module);
    expect(loader.invalidate("users")).toBe(1);
    await expect(loader.load(manifest())).resolves.toBe(module);
    expect(options.sourceLoader).toHaveBeenCalledTimes(2);
    expect(options.importer).toHaveBeenCalledTimes(2);
  });

  it("verifies a complete module graph and imports the entry from its original URL", async () => {
    const chunkIntegrity = { algorithm: "sha384" as const, digest: "ZWZnaA==" };
    const sources: Record<string, string> = {
      "https://cdn.example.com/users.js": 'import { rows } from "./chunk-abc.js"; export default {};',
      "https://cdn.example.com/chunk-abc.js": "export const rows = [];"
    };
    const sourceLoader = vi.fn(async (url: string) => ({ url, bytes: bytesOf(sources[url]!) }));
    const importer = vi.fn(async () => ({ default: module }));
    const installModuleIntegrity = vi.fn(async () => undefined);
    const loader = new RemoteModuleLoader({
      runtimeVersion: "1.4.0",
      importer,
      verifiedImporter: importer,
      verifyIntegrity: vi.fn(async () => true),
      sourceLoader,
      installModuleIntegrity
    });

    await expect(loader.load(manifest({ moduleIntegrity: { "./chunk-abc.js": chunkIntegrity } }))).resolves.toBe(module);
    expect(sourceLoader).toHaveBeenCalledTimes(2);
    expect(sourceLoader).toHaveBeenNthCalledWith(1, "https://cdn.example.com/users.js", manifest().integrity, expect.any(AbortSignal));
    expect(sourceLoader).toHaveBeenNthCalledWith(2, "https://cdn.example.com/chunk-abc.js", chunkIntegrity, expect.any(AbortSignal));
    expect(installModuleIntegrity).toHaveBeenCalledWith({
      "https://cdn.example.com/users.js": "sha256-YWJjZA==",
      "https://cdn.example.com/chunk-abc.js": "sha384-ZWZnaA=="
    });
    expect(importer).toHaveBeenCalledWith("https://cdn.example.com/users.js", expect.any(AbortSignal));
  });

  it("fails closed for undeclared and computed graph imports", async () => {
    const undeclared = base('import "./missing.js"; export default {};');
    await expect(new RemoteModuleLoader({ ...undeclared, installModuleIntegrity: vi.fn() }).load(manifest())).rejects.toThrow(/not declared in moduleIntegrity/);
    expect(undeclared.importer).not.toHaveBeenCalled();

    const computed = base('const name = "chunk.js"; import(`./${name}`); export default {};');
    await expect(new RemoteModuleLoader({ ...computed, installModuleIntegrity: vi.fn() }).load(manifest())).rejects.toThrow(/computed dynamic import/);
    expect(computed.importer).not.toHaveBeenCalled();
  });

  it("rejects conflicting normalized graph digests", async () => {
    const loader = new RemoteModuleLoader({ ...base("export default {};"), installModuleIntegrity: vi.fn() });
    await expect(loader.load(manifest({
      moduleIntegrity: {
        "./chunk.js": { algorithm: "sha384", digest: "YWJjZA==" },
        "https://cdn.example.com/chunk.js": { algorithm: "sha384", digest: "ZWZnaA==" }
      }
    }))).rejects.toThrow(/conflicting integrity metadata/);
  });

  it("rejects graph modules outside the effective origin policy and unreachable declarations", async () => {
    const crossOrigin = new RemoteModuleLoader({ ...base('import "https://evil.example/chunk.js"; export default {};'), installModuleIntegrity: vi.fn() });
    await expect(crossOrigin.load(manifest({ moduleIntegrity: { "https://evil.example/chunk.js": { algorithm: "sha384", digest: "YWJjZA==" } } }))).rejects.toThrow(/origin is not allowed/);

    const unreachable = new RemoteModuleLoader({ ...base("export default {};"), installModuleIntegrity: vi.fn() });
    await expect(unreachable.load(manifest({ moduleIntegrity: { "./unused.js": { algorithm: "sha384", digest: "YWJjZA==" } } }))).rejects.toThrow(/unreachable modules/);
  });

  it("does not reuse a cached namespace when integrity metadata changes", async () => {
    const installed = new Map<string, string>();
    const installModuleIntegrity = vi.fn((graph: Record<string, string>) => {
      for (const [url, integrity] of Object.entries(graph)) {
        const previous = installed.get(url);
        if (previous && previous !== integrity) throw new Error(`conflicting cached digest for ${url}`);
        installed.set(url, integrity);
      }
    });
    const options = { ...base("export default {};"), installModuleIntegrity };
    const loader = new RemoteModuleLoader(options);
    await expect(loader.load(manifest())).resolves.toBe(module);
    await expect(loader.load(manifest({ integrity: { algorithm: "sha256", digest: "ZWZnaA==" } }))).rejects.toThrow("conflicting cached digest");
    expect(options.sourceLoader).toHaveBeenCalledTimes(2);
  });

  it("fails when a document already assigned a different digest to a module URL", async () => {
    const url = "https://cdn.example.com/conflict-test.js";
    await installBrowserModuleIntegrity({ [url]: "sha384-YWJjZA==" });
    await expect(installBrowserModuleIntegrity({ [url]: "sha384-ZWZnaA==" })).rejects.toThrow(/different integrity digest/);
  });

  it("imports directly only for an explicitly enabled unsigned loopback module", async () => {
    const options = { ...base("export default {};"), sourceLoader: vi.fn(), installModuleIntegrity: vi.fn(), transportPolicy: { allowInsecureLoopback: true, integrity: "optional" as const } };
    const loader = new RemoteModuleLoader(options);
    await expect(loader.load(manifest({ entry: "http://127.0.0.1:5173/users.js", allowedOrigins: ["http://127.0.0.1:5173"], integrity: undefined }))).resolves.toBe(module);
    expect(options.sourceLoader).not.toHaveBeenCalled();
    expect(options.installModuleIntegrity).not.toHaveBeenCalled();
    expect(options.importer).toHaveBeenCalledWith("http://127.0.0.1:5173/users.js", expect.any(AbortSignal));
  });

  it("requires integrity for HTTPS even when development integrity is optional", async () => {
    const options = { ...base("export default {};"), transportPolicy: { allowInsecureLoopback: true, integrity: "optional" as const } };
    await expect(new RemoteModuleLoader(options).load(manifest({ integrity: undefined }))).rejects.toThrow("integrity metadata is required");
    expect(options.importer).not.toHaveBeenCalled();
  });

  it("requires both development policy switches for unsigned loopback modules", async () => {
    const unsigned = manifest({ entry: "http://127.0.0.1:5173/users.js", allowedOrigins: ["http://127.0.0.1:5173"], integrity: undefined });
    await expect(new RemoteModuleLoader({ ...base("export default {};"), transportPolicy: { integrity: "optional" } }).load(unsigned)).rejects.toThrow("Remote transport is not allowed");
    await expect(new RemoteModuleLoader({ ...base("export default {};"), transportPolicy: { allowInsecureLoopback: true } }).load(unsigned)).rejects.toThrow("integrity metadata is required");
  });

  it("projects direct ESM Vite styles when development integrity is optional", async () => {
    const sourceStyle = document.createElement("style");
    sourceStyle.dataset.viteDevId = "/src/direct.css";
    sourceStyle.textContent = ".direct { display: grid; }";
    const importer = vi.fn(async () => {
      document.head.appendChild(sourceStyle);
      return { default: module };
    });
    const loader = new RemoteModuleLoader({
      runtimeVersion: "1.4.0",
      importer,
      verifyIntegrity: vi.fn(async () => true),
      transportPolicy: { allowInsecureLoopback: true, integrity: "optional" }
    });
    const loaded = await loader.load(manifest({ entry: "http://localhost:5173/users.js", allowedOrigins: ["http://localhost:5173"], integrity: undefined }));
    const host = document.createElement("div");
    const shadowRoot = host.attachShadow({ mode: "open" });
    const target = document.createElement("div");
    shadowRoot.appendChild(target);
    await loaded.mount({ target, shadowRoot } as never);
    expect(document.head.contains(sourceStyle)).toBe(false);
    expect(shadowRoot.querySelector('style[data-camille-vite-dev-id="/src/direct.css"]')?.textContent).toContain("display: grid");
    await loaded.unmount();
  });
});
