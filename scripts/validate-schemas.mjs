import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { linkSchema, validateIntegratedManifest, validateMicroAppSchema } from "../packages/schema-core/dist/index.js";
import { readFile } from "node:fs/promises";

const root = resolve("apps/examples");
const directories = await readdir(root, { withFileTypes: true });
let failed = false;

// Symbolic references resolve against the host registry, which JSON Schema cannot check. Linking
// here turns "valid JSON, unknown component type at render" into a build failure.
const registry = JSON.parse(await readFile(resolve(root, "host-registry.json"), "utf8"));
for (const directory of directories.filter((entry) => entry.isDirectory())) {
  const file = resolve(root, directory.name, "schema.json");
  // requireNodeIds is on here: stable ids are what let render keys, telemetry and schema diffs
  // refer to the same node across versions. The library default stays off for compatibility.
  const result = validateMicroAppSchema(JSON.parse(await readFile(file, "utf8")), { requireNodeIds: true });
  if (result.ok) {
    const unresolved = linkSchema(result.value, registry, { strictPermissions: true });
    if (unresolved.length === 0) console.log(`✓ ${directory.name}/schema.json`);
    else {
      failed = true;
      for (const issue of unresolved) console.error(`✗ ${directory.name}/schema.json ${issue.path}: ${issue.message}`);
    }
  } else {
    failed = true;
    for (const issue of result.errors) console.error(`✗ ${directory.name}/schema.json ${issue.path}: ${issue.message}`);
  }
  const manifestFile = resolve(root, directory.name, "integrated-manifest.json");
  const manifest = validateIntegratedManifest(JSON.parse(await readFile(manifestFile, "utf8")));
  if (manifest.ok) console.log(`✓ ${directory.name}/integrated-manifest.json`);
  else {
    failed = true;
    for (const issue of manifest.errors) console.error(`✗ ${directory.name}/integrated-manifest.json ${issue.path}: ${issue.message}`);
  }
}
if (failed) process.exitCode = 1;
