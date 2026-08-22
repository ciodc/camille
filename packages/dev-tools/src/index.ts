import { spawn, type ChildProcess } from "node:child_process";

export interface DevelopmentProcessOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export { assertPortAvailable } from "./ports.js";

export const spawnDevelopmentProcess = (args: readonly string[], options: DevelopmentProcessOptions = {}): ChildProcess => spawn("pnpm", args, {
  ...options,
  stdio: "inherit",
  detached: process.platform !== "win32",
});

export const terminateDevelopmentProcess = (child: ChildProcess, signal: NodeJS.Signals = "SIGTERM"): void => {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch (error) {
    if (!(error instanceof Error) || !["ESRCH", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
  try {
    child.kill(signal);
  } catch (error) {
    if (!(error instanceof Error) || !["ESRCH", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
};

export const terminateDevelopmentProcesses = (children: readonly ChildProcess[], signal: NodeJS.Signals = "SIGTERM"): void => {
  for (const child of children) terminateDevelopmentProcess(child, signal);
};

export { allocateEphemeralPort, waitForHttp } from "./ports.js";
export { loadCamilleDevProject, DevelopmentProjectError } from "./project.js";
export { startDevelopment } from "./orchestrator.js";
export { DevelopmentCacheStore } from "./cache/store.js";
export { verifyHostCatalog } from "./catalog.js";
export { acquireDevelopmentSessionLock, clearDevelopmentTemporaryStorage } from "./session.js";
export { buildProduction, buildProductionRemotes, checkProductionRemotes, generateProductionCatalog, prepareProductionRemotes } from "./production.js";
export { buildModuleIntegrityGraph } from "./module-graph.js";
export { parseProductionTarget, runCamilleDevCli } from "./cli.js";
