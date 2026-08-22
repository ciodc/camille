import { describe, expect, it, vi } from "vitest";
import { DynamicCatalogResolver } from "@camille/module-loader/control-plane";
import { CatalogSchemaResolver } from "./catalog-schema-resolver.js";
import { MicroAppRouter } from "./index.js";

const schema = {
  schemaVersion: "1.0.0", id: "user-center", version: "1.0.0",
  routes: [{ path: "/users", root: { type: "stack" } }]
};

const digestOf = async (body: string) => {
  const bytes = new TextEncoder().encode(body);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-384", bytes));
  let binary = ""; for (const value of digest) binary += String.fromCharCode(value);
  return btoa(binary);
};

const record = (schemaUrl: string, schemaIntegrity?: string) => ({
  appId: "user-center",
  channels: { stable: { version: "1.4.0", manifestUrl: "https://cdn.example.com/user-center/1.4.0/manifest.json", schemaUrl, schemaIntegrity } }
});

const catalogFor = (body: unknown) => new DynamicCatalogResolver({
  allowedOrigins: ["https://catalog.example.com", "https://cdn.example.com"],
  fetcher: vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
  allowUnsignedCatalogs: true
});

const resolverFor = (body: unknown) => new CatalogSchemaResolver({
  catalog: catalogFor(body),
  catalogUrl: (appId) => `https://catalog.example.com/${appId}.json`,
  context: () => ({ subjectId: "u1" })
});

describe("CatalogSchemaResolver", () => {
  it("resolves the schema declared by the selected catalog version", async () => {
    const location = await resolverFor(record("https://cdn.example.com/user-center/1.4.0/schema.json")).resolve("user-center");
    expect(location).toMatchObject({ url: "https://cdn.example.com/user-center/1.4.0/schema.json", version: "1.4.0" });
  });

  it("reports a catalog version that ships no schema", async () => {
    const catalog = { appId: "user-center", channels: { stable: { version: "1.4.0", manifestUrl: "https://cdn.example.com/m.json" } } };
    await expect(resolverFor(catalog).resolve("user-center")).rejects.toThrow("declares no schema");
  });

  it("carries the catalog's schema digest through to the router", async () => {
    const body = JSON.stringify(schema);
    const integrity = `sha384-${await digestOf(body)}`;
    const location = await resolverFor(record("https://cdn.example.com/schema.json", integrity)).resolve("user-center");
    expect(location.integrity).toEqual({ algorithm: "sha384", digest: integrity.slice("sha384-".length) });
  });
});

describe("MicroAppRouter with a catalog-resolved schema", () => {
  const registration = { appId: "user-center", mountPath: "/microapps/user-center", schemaUrl: "/unused.json" };

  it("loads the catalog-selected schema and reports its version", async () => {
    const body = JSON.stringify(schema);
    const integrity = `sha384-${await digestOf(body)}`;
    const router = new MicroAppRouter([registration], async () => new Response(body, { headers: { "content-type": "application/json" } }), {
      allowedOrigins: ["https://cdn.example.com"],
      requireSchemaIntegrity: true,
      schemaResolver: resolverFor(record("https://cdn.example.com/schema.json", integrity))
    });
    await expect(router.load("/microapps/user-center/users")).resolves.toMatchObject({ appId: "user-center", schemaVersion: "1.4.0" });
  });

  it("rejects a schema whose bytes do not match the catalog digest", async () => {
    const integrity = `sha384-${await digestOf(JSON.stringify(schema))}`;
    const tampered = JSON.stringify({ ...schema, routes: [{ path: "/users", root: { type: "injected" } }] });
    const router = new MicroAppRouter([registration], async () => new Response(tampered, { headers: { "content-type": "application/json" } }), {
      allowedOrigins: ["https://cdn.example.com"],
      schemaResolver: resolverFor(record("https://cdn.example.com/schema.json", integrity))
    });
    await expect(router.load("/microapps/user-center/users")).rejects.toThrow("integrity verification failed");
  });

  it("refuses an unsigned schema when the host requires integrity", async () => {
    const router = new MicroAppRouter([registration], vi.fn(), {
      allowedOrigins: ["https://cdn.example.com"],
      requireSchemaIntegrity: true,
      schemaResolver: resolverFor(record("https://cdn.example.com/schema.json"))
    });
    await expect(router.load("/microapps/user-center/users")).rejects.toThrow("missing required integrity metadata");
  });
});
