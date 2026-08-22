import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface DevelopmentSessionState {
  pid: number;
  startedAt: string;
  host: { port: number; origin: string; id?: string; startScript?: string };
  gateway?: { port: number; origin: string };
  liveApplications: Record<string, { port: number; origin: string }>;
}

const sessionFile = (root: string) => path.join(root, ".camille", "state", "session.json");
const lockFile = (root: string) => path.join(root, ".camille", "dev.lock");
const processIsAlive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code !== "ESRCH"; }
};

export const acquireDevelopmentSessionLock = async (root: string): Promise<() => Promise<void>> => {
  const file = lockFile(root);
  const token = randomUUID();
  await mkdir(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(file, `${JSON.stringify({ pid: process.pid, token, startedAt: new Date().toISOString() })}\n`, { flag: "wx" });
      return async () => {
        try {
          const current = JSON.parse(await readFile(file, "utf8")) as { token?: string };
          if (current.token === token) await rm(file, { force: true });
        } catch { /* already released or replaced */ }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let ownerPid = 0;
      try { ownerPid = Number((JSON.parse(await readFile(file, "utf8")) as { pid?: number }).pid); } catch { /* malformed lock is stale */ }
      if (Number.isSafeInteger(ownerPid) && ownerPid > 0 && processIsAlive(ownerPid)) throw new Error(`Camille development session is already running for this project (pid ${ownerPid})`);
      await rm(file, { force: true });
    }
  }
  throw new Error("Unable to acquire Camille development session lock");
};

export const clearDevelopmentTemporaryStorage = async (root: string): Promise<void> => {
  const camilleRoot = path.join(root, ".camille");
  await Promise.all([
    rm(path.join(camilleRoot, "tmp"), { recursive: true, force: true }),
    rm(path.join(camilleRoot, "state"), { recursive: true, force: true }),
  ]);
};
export const writeDevelopmentSession = async (root: string, state: DevelopmentSessionState): Promise<void> => {
  const file = sessionFile(root); await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`; await writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`); await rename(temporary, file);
};
export const clearDevelopmentSession = async (root: string): Promise<void> => { await rm(sessionFile(root), { force: true }); };
