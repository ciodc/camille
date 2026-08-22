// Precompiles the JSON Schemas into standalone validator modules.
//
// Ajv builds validators by generating JavaScript and evaluating it with `new Function`. The host
// ships a CSP without `unsafe-eval`, so compiling in the browser throws an EvalError and takes the
// whole bundle down. Generating the same validators at build time keeps strict Ajv validation in
// the browser with no runtime evaluation.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";
import { integratedManifestJsonSchema, microAppJsonSchema } from "../dist/microapp-schema.js";

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(here, "..", "src", "generated");

const ajv = new Ajv2020({ allErrors: true, strict: true, code: { source: true, esm: true } });
ajv.addSchema(microAppJsonSchema, "microapp");
ajv.addSchema(integratedManifestJsonSchema, "manifest");

const generated = standaloneCode(ajv, { validateMicroAppSchema: "microapp", validateIntegratedManifest: "manifest" });

// Ajv emits `export` for the validators but still pulls its runtime helpers in with `require`,
// which leaves a module Node cannot classify (ERR_AMBIGUOUS_MODULE_SYNTAX). Rewrite those few
// requires into real imports and hoist them.
const imports = new Map();
const body = generated.replace(
  /const\s+(\w+)\s*=\s*require\("([^"]+)"\)(\.default)?;?/g,
  (_match, binding, specifier, isDefault) => {
    imports.set(binding, { specifier, isDefault: Boolean(isDefault) });
    return "";
  }
);

// Node's ESM resolver needs the file extension on deep imports, and Ajv's runtime helpers are CJS,
// so the default interop shape is normalised here.
const importLines = [...imports.entries()].flatMap(([binding, { specifier, isDefault }], index) => {
  const resolved = /\.[cm]?js$/.test(specifier) ? specifier : `${specifier}.js`;
  const alias = `__ajvRuntime${index}`;
  return isDefault
    ? [`import ${alias} from "${resolved}";`, `const ${binding} = ${alias}.default ?? ${alias};`]
    : [`import ${alias} from "${resolved}";`, `const ${binding} = ${alias};`];
});

const source = [
  "// GENERATED FILE — do not edit.",
  "// Produced by scripts/generate-validators.mjs. Run `pnpm --filter @camille/schema-core generate:validators`",
  "// after changing microapp-schema.ts, and commit the result.",
  ...importLines,
  body.replace(/^"use strict";/, "")
].join("\n");

await mkdir(outputDir, { recursive: true });
await writeFile(resolve(outputDir, "validators.js"), source);
await writeFile(
  resolve(outputDir, "validators.d.ts"),
  [
    "import type { ErrorObject } from \"ajv\";",
    "type Validator = ((input: unknown) => boolean) & { errors?: ErrorObject[] | null };",
    "export declare const validateMicroAppSchema: Validator;",
    "export declare const validateIntegratedManifest: Validator;",
    ""
  ].join("\n")
);

console.log(`✓ generated standalone validators (${source.length} bytes)`);
