const from = process.env.SCHEMA_PROMOTE_FROM; const to = process.env.SCHEMA_PROMOTE_TO; const dryRun = process.argv.includes("--dry-run") || process.env.RELEASE_MUTATION !== "true";
if (!from || !to) { console.error("SCHEMA_PROMOTE_FROM and SCHEMA_PROMOTE_TO are required"); process.exitCode = 1; } else console.log(`${dryRun ? "DRY RUN: " : ""}promote immutable schema release ${from} -> ${to}`);
