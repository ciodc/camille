import { describe, expect, it, vi } from "vitest";
import { EndpointIdentityProvider, StaticIdentityProvider, anonymousSubject } from "./identity.js";
import { PermissionEngine } from "./index.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("EndpointIdentityProvider", () => {
  it("issues permissions from the server response", async () => {
    const fetcher = vi.fn(async () => json({ subjectId: "u1", permissions: ["user.read"], tenantId: "acme" }));
    const subject = await new EndpointIdentityProvider({ endpoint: "/session", fetcher }).resolve();
    expect(subject).toMatchObject({ subjectId: "u1", tenantId: "acme", permissions: ["user.read"] });
  });

  it("grants nothing when the caller is unauthenticated", async () => {
    const fetcher = vi.fn(async () => json({}, 401));
    expect(await new EndpointIdentityProvider({ endpoint: "/session", fetcher }).resolve()).toBeUndefined();
  });

  it("fails closed when the identity service is unreachable", async () => {
    const onError = vi.fn();
    const fetcher = vi.fn(async () => { throw new Error("offline"); });
    expect(await new EndpointIdentityProvider({ endpoint: "/session", fetcher, onError }).resolve()).toBeUndefined();
    expect(onError).toHaveBeenCalled();
  });

  it("fails closed when the response is not a subject", async () => {
    const fetcher = vi.fn(async () => json({ permissions: ["admin"] }));
    expect(await new EndpointIdentityProvider({ endpoint: "/session", fetcher }).resolve()).toBeUndefined();
  });

  it("coalesces concurrent resolutions into one request", async () => {
    const fetcher = vi.fn(async () => json({ subjectId: "u1", permissions: [], expiresAt: Date.now() + 600_000 }));
    const provider = new EndpointIdentityProvider({ endpoint: "/session", fetcher });
    await Promise.all([provider.resolve(), provider.resolve(), provider.resolve()]);
    await provider.resolve();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("re-resolves after an unauthenticated result rather than caching it", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({ subjectId: "u1", permissions: ["user.read"] }));
    const provider = new EndpointIdentityProvider({ endpoint: "/session", fetcher });
    expect(await provider.resolve()).toBeUndefined();
    expect(await provider.resolve()).toMatchObject({ subjectId: "u1" });
  });
});

describe("anonymous fallback", () => {
  it("grants no permission when no subject is resolved", async () => {
    const subject = await new StaticIdentityProvider(undefined).resolve() ?? anonymousSubject;
    const permissions = new PermissionEngine({ permissions: subject.permissions });
    expect(permissions.has("user.read")).toBe(false);
    expect(permissions.has("anything")).toBe(false);
  });
});
