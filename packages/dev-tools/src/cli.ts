import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import path from "node:path";
import { DevelopmentCacheStore } from "./cache/store.js";
import { verifyHostCatalog } from "./catalog.js";
import { resolveDevelopmentEnvironment } from "./environment.js";
import { startDevelopment } from "./orchestrator.js";
import { assertPortAvailable } from "./ports.js";
import { buildProductionRemotes, buildProductionTarget, checkProductionRemotes, generateProductionCatalog, type ProductionTarget } from "./production.js";
import { loadCamilleDevProject } from "./project.js";

const usage = "Usage: camille-dev <check-host|check-configs|check-catalog|app|all|remotes|cache|build|build-remotes|generate-catalog|check-production> [--project-root <path>]";
const options = { "project-root": { type: "string" as const }, app: { type: "string" as const }, host: { type: "boolean" as const }, help: { type: "boolean" as const } };

const parseCommandArguments = (args: readonly string[]) => {
  try {
    return parseArgs({ args, options, allowPositionals: true, strict: true });
  } catch (error) {
    const unknown = error instanceof Error && /Unknown option '([^']+)'/.exec(error.message);
    if (unknown) throw new Error(`Unknown option: ${unknown[1]}`);
    throw error;
  }
};

export function parseProductionTarget(commandArgs: readonly string[]): ProductionTarget {
  const args = commandArgs[0] === "build" ? commandArgs.slice(1) : commandArgs;
  let values: ReturnType<typeof parseCommandArguments>["values"];
  let positionals: string[];
  try {
    ({ values, positionals } = parseCommandArguments(args));
  } catch {
    throw new Error("build requires exactly one of --app <application-id> or --host");
  }
  if (positionals.length || (values.host && values.app) || (!values.host && !values.app)) throw new Error("build requires exactly one of --app <application-id> or --host");
  return values.host ? { kind: "host" } : { kind: "app", id: values.app! };
}

const runCheckScripts = async (root: string) => {
  const project = await loadCamilleDevProject(root);
  let checked = 0;
  for (const application of project.applications) {
    if (!application.checkScript) continue;
    const environment = resolveDevelopmentEnvironment(application.environment, { CAMILLE_DEVELOPMENT: "true", CAMILLE_DEV_PORT: "49152", CAMILLE_HOST_ORIGIN: project.host.origin, CAMILLE_CATALOG_URL: project.catalogPath });
    await new Promise<void>((resolve, reject) => {
      const child = spawn("pnpm", ["--filter", application.id, application.checkScript!], { cwd: project.root, stdio: "inherit", env: environment });
      child.once("error", reject);
      child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`${application.id}: ${application.checkScript} exited with ${code}`)));
    });
    checked += 1;
  }
  console.log(`Validated ${project.applications.length} Camille development application configurations (${checked} project checks)`);
};

type CommandContext = { root: string; app?: string; positionals: string[] };
const commands: Record<string, { usage: string; run(context: CommandContext): Promise<void> }> = {
  "check-host": { usage: "check-host", async run({ root }) { const project = await loadCamilleDevProject(root); await assertPortAvailable(project.host.port, `host port ${project.host.port}`); console.log(`Host port ${project.host.port} is available`); } },
  "check-configs": { usage: "check-configs", async run({ root }) { await runCheckScripts(root); } },
  "check-catalog": { usage: "check-catalog", async run({ root }) { const project = await loadCamilleDevProject(root); await verifyHostCatalog(project); console.log(`Validated live development catalog for ${project.applications.length} applications`); } },
  app: { usage: "app --app <application-id>", async run({ root, app }) { if (!app) throw new Error("app requires --app <application-id>"); await startDevelopment(await loadCamilleDevProject(root), "selected", app); } },
  all: { usage: "all", async run({ root }) { await startDevelopment(await loadCamilleDevProject(root), "all"); } },
  remotes: { usage: "remotes [--app <application-id>]", async run({ root, app }) { await startDevelopment(await loadCamilleDevProject(root), "remotes", app); } },
  cache: { usage: "cache <clear|prune|status>", async run({ root, positionals }) { if (positionals.length !== 1) throw new Error("Usage: camille-dev cache <clear|prune|status>"); const project = await loadCamilleDevProject(root); const store = await DevelopmentCacheStore.open(project.root, project.cache.maxBytes, project.cache.directory); if (positionals[0] === "status") console.log(JSON.stringify(store.summary(), null, 2)); else if (positionals[0] === "clear") { await store.clear(); console.log("Cleared Camille development cache"); } else if (positionals[0] === "prune") { await store.prune(); console.log("Pruned Camille development cache"); } else throw new Error("Usage: camille-dev cache <clear|prune|status>"); } },
  build: { usage: "build (--app <application-id>|--host)", async run({ root, positionals }) { await buildProductionTarget(root, parseProductionTarget(positionals)); } },
  "build-remotes": { usage: "build-remotes", async run({ root }) { await buildProductionRemotes(root); } },
  "generate-catalog": { usage: "generate-catalog", async run({ root }) { console.log(`Generated page configuration for ${await generateProductionCatalog(root)} production remote(s)`); } },
  "check-production": { usage: "check-production", async run({ root }) { console.log(`Validated ${await checkProductionRemotes(root)} production remote(s)`); } },
};

export async function runCamilleDevCli(args: readonly string[], workingDirectory = process.cwd()): Promise<void> {
  const [command, ...commandArgs] = args;
  if (!command || command === "--help" || command === "-h") { console.log(usage); return; }
  const entry = commands[command];
  if (!entry) throw new Error(usage);
  const { values, positionals } = parseCommandArguments(commandArgs);
  if (values.help) { console.log(`Usage: camille-dev ${entry.usage}`); return; }
  await entry.run({ root: path.resolve(values["project-root"] ?? workingDirectory), app: values.app, positionals: command === "build" ? ["build", ...commandArgs] : positionals });
}
