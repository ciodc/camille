import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateIntegratedManifestFile, validateSchemaFile } from "./index.js";

describe("validateSchemaFile", () => {
  it("reports malformed JSON without throwing", async () => {
    const directory = await mkdtemp(join(tmpdir(), "camille-schema-"));
    const file = join(directory, "schema.json");
    await writeFile(file, "{broken");
    const result = await validateSchemaFile(file);
    expect(result.ok).toBe(false);
    expect(result.errors[0]?.keyword).toBe("parse");
  });
});

describe("validateIntegratedManifestFile", () => {
  it("validates canonical integrated manifests", async () => {
    const directory = await mkdtemp(join(tmpdir(), "camille-manifest-"));
    const file = join(directory, "integrated-manifest.json");
    await writeFile(file, JSON.stringify({ manifestVersion: "1.0.0", id: "users", version: "1.0.0", runtimeRange: ">=1.0.0 <2.0.0", framework: "react", entry: "./entry.js", routes: [{ path: "/users", title: "Users" }], capabilities: [] }));
    expect(await validateIntegratedManifestFile(file)).toEqual({ file, ok: true, errors: [] });
  });
});
