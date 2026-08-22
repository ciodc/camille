// Renders every route of every example schema against a stub registry built from the host registry.
//
// Validation proves the document is well formed and linking proves its symbols resolve; neither
// proves the tree actually renders. This is the check that catches a prop contract violation, a
// component that throws on the props a schema passes, or a route whose tree produces nothing.
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComponentRegistry } from "../packages/component-registry/dist/index.js";
import { MicroAppRenderer } from "../packages/microapp-runtime/dist/index.js";
import { validateMicroAppSchema, linkSchema } from "../packages/schema-core/dist/index.js";

const root = resolve("apps/examples");
const registryManifest = JSON.parse(await readFile(resolve(root, "host-registry.json"), "utf8"));

// A stub for each registered type: renders its children, so a whole tree produces markup without
// any host UI library present.
const registry = new ComponentRegistry();
for (const type of registryManifest.components) {
  registry.register({
    type,
    component: ({ children }) => createElement("div", { "data-component": type }, children)
  });
}

let failed = false;
const directories = await readdir(root, { withFileTypes: true });

for (const directory of directories.filter((entry) => entry.isDirectory())) {
  const name = directory.name;
  const file = resolve(root, name, "schema.json");
  let parsed;
  try { parsed = JSON.parse(await readFile(file, "utf8")); } catch { continue; }

  const result = validateMicroAppSchema(parsed);
  if (!result.ok) {
    console.error(`✗ ${name}/schema.json failed validation; run pnpm validate:schemas`);
    failed = true;
    continue;
  }

  const unresolved = linkSchema(result.value, registryManifest, { strictPermissions: true });
  if (unresolved.length > 0) {
    console.error(`✗ ${name}/schema.json has unresolved symbols; run pnpm validate:schemas`);
    failed = true;
    continue;
  }

  for (const route of result.value.routes) {
    try {
      // Every permission granted: this checks that the tree renders, not who may see it.
      const markup = renderToStaticMarkup(
        createElement(MicroAppRenderer, {
          schema: result.value,
          routePath: route.path,
          registry,
          hasPermission: () => true
        })
      );
      if (!markup || markup.length === 0) throw new Error("route produced no markup");
      console.log(`✓ ${name}${route.path} rendered (${markup.length} chars)`);
    } catch (error) {
      console.error(`✗ ${name}${route.path}: ${error instanceof Error ? error.message : String(error)}`);
      failed = true;
    }
  }
}

if (failed) process.exitCode = 1;
