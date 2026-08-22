import { describe, expect, it } from "vitest";
import { validateIntegratedManifest } from "./index.js";

const base = {
  manifestVersion: "1.0.0",
  id: "users",
  version: "1.2.0",
  runtimeRange: ">=1.0.0 <2.0.0",
  framework: "react",
  entry: "https://cdn.example.com/users/1.2.0/index.html",
  entryType: "html",
  federation: {
    remoteName: "users",
    exposedModule: "./microapp",
    remoteType: "script",
    integrity: { algorithm: "sha384", digest: "YWJjZA==" }
  },
  routes: [{ path: "/users", title: "Users" }],
  capabilities: [],
  allowedOrigins: ["https://cdn.example.com"],
  integrity: { algorithm: "sha384", digest: "ZWZnaA==" }
} as const;

describe("HTML entry federation manifest", () => {
  it("accepts a federated HTML entry", () => {
    expect(validateIntegratedManifest(base)).toEqual({ ok: true, value: base });
  });

  it("accepts a verified module graph for an ESM federation container", () => {
    const value = {
      ...base,
      federation: {
        ...base.federation,
        remoteType: "module",
        moduleIntegrity: { "./assets/container-chunk.js": { algorithm: "sha384", digest: "ZWZnaA==" } }
      }
    } as const;
    expect(validateIntegratedManifest(value)).toEqual({ ok: true, value });
  });

  it("requires a federation descriptor", () => {
    const withoutFederation = { ...base, federation: undefined };
    expect(validateIntegratedManifest(withoutFederation).ok).toBe(false);
  });

  it("accepts HTML federation manifests without integrity when runtime policy makes it optional", () => {
    const withoutIntegrity = { ...base, integrity: undefined };
    expect(validateIntegratedManifest(withoutIntegrity)).toEqual({ ok: true, value: withoutIntegrity });
  });

  it("rejects federation descriptors on module entries", () => {
    expect(validateIntegratedManifest({ ...base, entryType: "module" }).ok).toBe(false);
  });

  it("rejects malformed exposed modules", () => {
    expect(validateIntegratedManifest({ ...base, federation: { ...base.federation, exposedModule: "microapp" } }).ok).toBe(false);
  });
});
