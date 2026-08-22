import { readFile } from "node:fs/promises";
import { validateIntegratedManifest, validateMicroAppSchema, type ValidationIssue } from "@camille/schema-core";

export interface FileValidation { file: string; ok: boolean; errors: ValidationIssue[] }

export async function validateSchemaFile(file: string): Promise<FileValidation> {
  try {
    const input: unknown = JSON.parse(await readFile(file, "utf8"));
    const result = validateMicroAppSchema(input);
    return result.ok ? { file, ok: true, errors: [] } : { file, ok: false, errors: result.errors };
  } catch (error) {
    return { file, ok: false, errors: [{ path: "/", keyword: "parse", message: error instanceof Error ? error.message : String(error) }] };
  }
}

export async function validateIntegratedManifestFile(file: string): Promise<FileValidation> {
  try {
    const input: unknown = JSON.parse(await readFile(file, "utf8"));
    const result = validateIntegratedManifest(input);
    return result.ok ? { file, ok: true, errors: [] } : { file, ok: false, errors: result.errors };
  } catch (error) {
    return { file, ok: false, errors: [{ path: "/", keyword: "parse", message: error instanceof Error ? error.message : String(error) }] };
  }
}
