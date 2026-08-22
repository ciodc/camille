import { describe, expect, it } from "vitest";
import { resolveFrameworkDemoRuntime } from "./runtime-mode";

describe("resolveFrameworkDemoRuntime", () => {
  it("uses the checked-in catalog for the integrated walkthrough", () => {
    expect(resolveFrameworkDemoRuntime(undefined, true)).toEqual({
      catalogUrl: "/camille-catalog.json",
      mode: "integrated",
      allowInsecureLoopback: true,
      manifestOrigins: []
    });
  });

  it("uses the generated catalog when remote mode supplies one", () => {
    expect(resolveFrameworkDemoRuntime(
      "/camille-dev-catalog.json",
      true,
      '["http://127.0.0.1:49152","http://127.0.0.1:49153"]'
    )).toEqual({
      catalogUrl: "/camille-dev-catalog.json",
      mode: "remote",
      allowInsecureLoopback: true,
      manifestOrigins: ["http://127.0.0.1:49152", "http://127.0.0.1:49153"]
    });
  });

  it("rejects a generated non-loopback manifest origin", () => {
    expect(() => resolveFrameworkDemoRuntime("/generated.json", true, '["https://cdn.example.com"]')).toThrow("loopback");
  });

  it("permits loopback in development for both modes, since both are served over it", () => {
    expect(resolveFrameworkDemoRuntime(undefined, true).allowInsecureLoopback).toBe(true);
    expect(resolveFrameworkDemoRuntime("/generated.json", true).allowInsecureLoopback).toBe(true);
  });

  it("refuses loopback outside development regardless of mode", () => {
    expect(resolveFrameworkDemoRuntime(undefined, false).allowInsecureLoopback).toBe(false);
    expect(resolveFrameworkDemoRuntime("/generated.json", false).allowInsecureLoopback).toBe(false);
  });
});
