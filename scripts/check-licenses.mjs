import { execFileSync } from "node:child_process";
const allowed = new Set(["MIT", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Apache-2.0"]);
const report = JSON.parse(execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], { encoding: "utf8" })); const denied = Object.keys(report).filter((license) => !allowed.has(license));
if (denied.length) { console.error(`Disallowed or unreviewed production licenses: ${denied.join(", ")}`); process.exitCode = 1; } else console.log(`✓ production licenses (${Object.keys(report).join(", ")})`);
