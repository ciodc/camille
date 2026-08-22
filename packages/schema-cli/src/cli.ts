#!/usr/bin/env node
import { validateSchemaFile } from "./index.js";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: camille-schema <schema.json> [...schema.json]");
  process.exitCode = 2;
} else {
  const results = await Promise.all(files.map(validateSchemaFile));
  for (const result of results) {
    if (result.ok) console.log(`✓ ${result.file}`);
    else for (const issue of result.errors) console.error(`✗ ${result.file} ${issue.path}: ${issue.message}`);
  }
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}
