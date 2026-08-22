import { describe, expect, it } from "vitest";
import { validateIntegratedManifest } from "./index.js";

const base = {
  manifestVersion: "1.0.0",
  id: "users",
  version: "1.0.0",
  runtimeRange: ">=1.0.0 <2.0.0",
  framework: "angular",
  entry: "https://cdn.example.com/users/index.html",
  entryType: "html",
  federation: { remoteName: "users", exposedModule: "./microapp", integrity: { algorithm: "sha384", digest: "YWJjZA==" } },
  routes: [{ path: "/users", title: "Users" }],
  capabilities: [{ name: "route.read", version: "1.0" }],
  allowedOrigins: ["https://cdn.example.com"],
  integrity: { algorithm: "sha384", digest: "YWJjZA==" }
};

describe("complete platform manifest", () => {
  it("accepts per-module integrity metadata for a module entry", () => {
    const { federation: _federation, ...moduleBase } = base;
    const value = {
      ...moduleBase,
      entry: "https://cdn.example.com/users/entry.js",
      entryType: "module",
      moduleIntegrity: {
        "./assets/users.js": { algorithm: "sha384", digest: "YWJjZA==" },
        "https://cdn.example.com/shared/runtime.js": { algorithm: "sha512", digest: "ZWZnaA==" }
      }
    };
    expect(validateIntegratedManifest(value)).toEqual({ ok: true, value });
  });

  it("rejects malformed module integrity and module graphs on HTML entries", () => {
    expect(validateIntegratedManifest({ ...base, moduleIntegrity: { "./chunk.js": { algorithm: "md5", digest: "YWJjZA==" } } }).ok).toBe(false);
    expect(validateIntegratedManifest({ ...base, moduleIntegrity: { "chunk.js": { algorithm: "sha384", digest: "YWJjZA==" } } }).ok).toBe(false);
    expect(validateIntegratedManifest({ ...base, moduleIntegrity: { "./chunk.js": { algorithm: "sha384", digest: "YWJjZA==" } } }).ok).toBe(false);
  });

  it("accepts all governance and runtime policies together", () => {
    const value = {
      ...base,
      isolation: { mode: "shadow-dom" },
      routing: { mode: "memory", basePath: "/users", sync: "path", deepLink: true },
      prefetch: { strategy: "visible", network: { disableOnSaveData: true, minimumEffectiveType: "3g" }, budget: { maxBytes: 500000, maxConcurrent: 2 }, prewarmContainer: true },
      sharedDependencies: { angular: { requiredVersion: "^19", singleton: true, strictVersion: true, fallback: "reject" } },
      instancePolicy: { multiple: true, maximum: 3, stateScope: "instance" },
      cachePolicy: "snapshot-state",
      composition: { allowChildren: true, allowedChildren: ["user-widget"], maximumDepth: 2 },
      budgets: { htmlBytes: 500000, remoteEntryBytes: 250000, mountMs: 3000, longTaskMs: 100 },
      compatibility: { manifest: "backward", events: "full", capabilities: "backward", deprecatedAfter: "2030-01-01" },
      rollout: { channel: "stable", canaryPercent: 5, fallbackVersion: "0.9.0", tenantOverrides: { acme: "1.1.0" }, killSwitch: false },
      ssr: { enabled: true, entry: "https://cdn.example.com/users/ssr.js", hydration: "islands", timeoutMs: 3000 },
      offlineCache: { enabled: true, manifestStrategy: "network-first", assetStrategy: "cache-first", maxAgeSeconds: 86400, lastKnownGood: true }
    };
    expect(validateIntegratedManifest(value)).toEqual({ ok: true, value });
  });

  it.each([
    ["isolation", { mode: "process" }],
    ["prefetch", { strategy: "always" }],
    ["cachePolicy", "forever"],
    ["rollout", { canaryPercent: 101 }],
    ["instancePolicy", { maximum: 0 }],
    ["ssr", { enabled: "yes" }]
  ])("rejects malformed %s policy", (key, value) => {
    const result = validateIntegratedManifest({ ...base, [key]: value });
    expect(result.ok).toBe(false);
  });
});
