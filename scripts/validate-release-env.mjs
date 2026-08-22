const modes = { package: ["CI_API_V4_URL", "CI_PROJECT_ID", "CI_JOB_TOKEN"], schema: ["SCHEMA_BUCKET", "SCHEMA_CDN_BASE_URL"], deploy: ["REVIEW_DEPLOY_COMMAND", "REVIEW_BASE_URL"] };
const mode = process.argv[2] ?? "package"; const missing = (modes[mode] ?? []).filter((name) => !process.env[name]);
if (!modes[mode]) { console.error(`Unknown release environment mode: ${mode}`); process.exitCode = 2; }
else if (missing.length) { console.error(`Missing required ${mode} variables: ${missing.join(", ")}`); process.exitCode = 1; }
else console.log(`✓ ${mode} release environment is configured`);
