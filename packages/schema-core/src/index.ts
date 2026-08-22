import Ajv2020Module, { type ErrorObject } from "ajv/dist/2020.js";
import { validateIntegratedManifest as generatedManifest, validateMicroAppSchema as generatedMicroApp } from "./generated/validators.js";
import type { IntegratedManifestValidationResult, IntegratedMicroAppManifest, MicroAppSchema, ValidationIssue, ValidationResult } from "./types.js";
import { checkSchemaBounds, type SchemaBounds } from "./bounds.js";

type Validator = ((input: unknown) => boolean) & { errors?: ErrorObject[] | null };
type AjvConstructor = new (options: { allErrors: boolean; strict: boolean }) => { compile(schema: object): Validator };
const Ajv2020 = Ajv2020Module as unknown as AjvConstructor;

// Validators are precompiled by scripts/generate-validators.mjs. Ajv builds validators by
// evaluating generated JavaScript, which a CSP without `unsafe-eval` blocks outright, so compiling
// in the browser is not an option. The generated modules are identical Ajv output with no eval.
const validate: Validator = generatedMicroApp;
const validateManifest: Validator = generatedManifest;

function issuePath(error: ErrorObject): string {
  if (error.keyword === "required") return `${error.instancePath}/${String(error.params.missingProperty)}`;
  return error.instancePath || "/";
}

export function validateMicroAppSchema(input: unknown, bounds?: Partial<SchemaBounds>): ValidationResult {
  if (validate(input)) {
    // Shape is valid; structural limits are checked separately because JSON Schema cannot
    // express depth, node count, or cross-node id uniqueness.
    const boundsIssues = checkSchemaBounds(input as MicroAppSchema, bounds);
    if (boundsIssues.length > 0) return { ok: false, errors: boundsIssues };
    return { ok: true, value: input as MicroAppSchema };
  }
  const errors: ValidationIssue[] = (validate.errors ?? []).map((error) => ({
    path: issuePath(error),
    message: error.message ?? "schema validation failed",
    keyword: error.keyword
  }));
  return { ok: false, errors };
}

export function validateIntegratedManifest(input: unknown): IntegratedManifestValidationResult {
  if (validateManifest(input)) return { ok: true, value: input as IntegratedMicroAppManifest };
  return { ok: false, errors: (validateManifest.errors ?? []).map((error) => ({ path: issuePath(error), message: error.message ?? "manifest validation failed", keyword: error.keyword })) };
}

/**
 * Compiles an arbitrary payload schema at runtime.
 *
 * This path uses Ajv's code generation and therefore requires `unsafe-eval`. It is intended for
 * Node-side tooling; browser hosts running under the platform CSP must precompile their event
 * payload schemas the same way the manifest validators are precompiled.
 */
export function compilePayloadValidator(schema: Record<string, unknown>): (payload: unknown) => boolean {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const validator = ajv.compile(schema);
  return (payload) => validator(payload);
}

export class MicroAppSchemaError extends Error {
  constructor(public readonly issues: ValidationIssue[]) {
    super(`Invalid MicroApp schema: ${issues.map((issue) => `${issue.path} ${issue.message}`).join("; ")}`);
    this.name = "MicroAppSchemaError";
  }
}

export function assertMicroAppSchema(input: unknown, bounds?: Partial<SchemaBounds>): asserts input is MicroAppSchema {
  const result = validateMicroAppSchema(input, bounds);
  if (!result.ok) throw new MicroAppSchemaError(result.errors);
}

export { integratedManifestJsonSchema, microAppJsonSchema } from "./microapp-schema.js";
export { checkSchemaBounds, defaultSchemaBounds, type SchemaBounds } from "./bounds.js";
export { assertLinkedSchema, linkSchema, SchemaLinkError, type HostRegistry, type LinkOptions } from "./linker.js";
export { describeDiff, diffSchemas, type ChangeKind, type SchemaChange, type SchemaDiff } from "./diff.js";
export type * from "./types.js";
