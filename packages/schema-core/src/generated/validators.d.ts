import type { ErrorObject } from "ajv";
type Validator = ((input: unknown) => boolean) & { errors?: ErrorObject[] | null };
export declare const validateMicroAppSchema: Validator;
export declare const validateIntegratedManifest: Validator;
