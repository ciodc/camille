#!/usr/bin/env node
import { runCamilleDevCli } from "../dist/cli.js";

try {
  await runCamilleDevCli(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
