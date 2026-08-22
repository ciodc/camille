import { describe, expect, it } from "vitest";
import { createContentSecurityPolicy, parseCspConnectOrigins } from "./content-security-policy.js";

describe("master content security policy", () => {
  it("allows verified blob execution and only the configured remote connections", () => {
    const policy = createContentSecurityPolicy(parseCspConnectOrigins("https://cdn.example.com,http://127.0.0.1:5173"));
    expect(policy).toContain("script-src 'self' blob:");
    expect(policy).toContain("connect-src 'self' https://cdn.example.com http://127.0.0.1:5173");
    expect(policy.split("; ").find((directive) => directive.startsWith("connect-src"))?.split(" ")).not.toContain("https:");
  });

  it("rejects paths, non-loopback HTTP, and loopback origins without explicit ports", () => {
    for (const value of ["https://cdn.example.com/assets", "http://cdn.example.com", "http://localhost"]) {
      expect(() => parseCspConnectOrigins(value)).toThrow("invalid remote origin");
    }
  });
});
