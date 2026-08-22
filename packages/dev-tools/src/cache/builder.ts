import { access, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { validateIntegratedManifest } from "@camille/schema-core";
import type { CamilleDevApplication, CamilleDevProject } from "../project.js";
import { createDevelopmentManifest, readDevelopmentRemoteEntry } from "../catalog.js";
import { copyArtifact, DevelopmentCacheStore, type CacheEntry } from "./store.js";

export type DevelopmentBuildPriority = "foreground" | "background";
export interface CachedApplication { appId: string; fingerprint: string; artifactDirectory: string; manifestPath: string; source: "hit" | "built" | "last-good"; entry: CacheEntry }
type Pending = { app: CamilleDevApplication; fingerprint: string; priority: DevelopmentBuildPriority; resolve: (value: CachedApplication) => void; reject: (error: unknown) => void };

export class DevelopmentBuildQueue {
  private readonly running = new Map<string, Promise<CachedApplication>>(); private readonly pending = new Map<string, Pending>(); private readonly foreground: Pending[] = []; private readonly background: Pending[] = []; private readonly children = new Set<ChildProcess>(); private active = 0; private activeBackground = 0; private stopped = false;
  constructor(private readonly project: CamilleDevProject, private readonly store: DevelopmentCacheStore, private readonly gatewayOrigin: () => string, private readonly onState: (appId: string, state: string) => void = () => undefined) {}
  private key(app: CamilleDevApplication, fingerprint: string): string { return `${app.id}:${fingerprint}`; }
  request(app: CamilleDevApplication, fingerprint: string, priority: DevelopmentBuildPriority): Promise<CachedApplication> {
    const hit = this.store.lookup(app.id, fingerprint); if (hit) { this.onState(app.id, "hit"); return Promise.resolve({ appId: app.id, fingerprint, artifactDirectory: this.store.artifactPath(app.id, hit), manifestPath: path.join(this.store.artifactPath(app.id, hit), "camille.manifest.json"), source: "hit", entry: hit }); }
    const key = this.key(app, fingerprint); const existing = this.running.get(key);
    if (existing) {
      const queued = this.pending.get(key);
      if (priority === "foreground" && queued?.priority === "background") {
        const index = this.background.indexOf(queued);
        if (index >= 0) { this.background.splice(index, 1); queued.priority = "foreground"; this.foreground.push(queued); this.schedule(); }
      }
      return existing;
    }
    const promise = new Promise<CachedApplication>((resolve, reject) => { const pending = { app, fingerprint, priority, resolve, reject }; this.pending.set(key, pending); (priority === "foreground" ? this.foreground : this.background).push(pending); this.schedule(); }); this.running.set(key, promise); void promise.then(() => { this.running.delete(key); this.pending.delete(key); }, () => { this.running.delete(key); this.pending.delete(key); }); return promise;
  }
  warm(applications: Array<{ app: CamilleDevApplication; fingerprint: string }>, onReady: (result: CachedApplication) => void = () => undefined): void { for (const item of applications) { this.onState(item.app.id, "queued"); void this.request(item.app, item.fingerprint, "background").then(onReady).catch((error) => this.onState(item.app.id, `failed: ${error instanceof Error ? error.message : String(error)}`)); } }
  cancel(): void { this.stopped = true; const error = new Error("Camille development cache build cancelled"); for (const pending of [...this.foreground.splice(0), ...this.background.splice(0)]) pending.reject(error); for (const child of this.children) { if (child.pid && process.platform !== "win32") { try { process.kill(-child.pid, "SIGTERM"); } catch (killError) { if ((killError as NodeJS.ErrnoException).code !== "ESRCH") throw killError; } } child.kill("SIGTERM"); } }
  private schedule(): void { while (this.active < this.project.cache.buildConcurrency) { const pending = this.foreground.shift() ?? (this.activeBackground < this.project.cache.backgroundConcurrency ? this.background.shift() : undefined); if (!pending) return; this.pending.delete(this.key(pending.app, pending.fingerprint)); this.active += 1; if (pending.priority === "background") this.activeBackground += 1; void this.build(pending).finally(() => { this.active -= 1; if (pending.priority === "background") this.activeBackground -= 1; this.schedule(); }); } }
  private runBuild(app: CamilleDevApplication): Promise<void> { return new Promise<void>((resolve, reject) => { const child = spawn("pnpm", ["--filter", app.id, app.buildScript], { cwd: this.project.root, stdio: "inherit", detached: process.platform !== "win32" }); this.children.add(child); child.once("error", reject); child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`${app.id}: ${app.buildScript} exited with ${code}`))); }).finally(() => { for (const child of this.children) if (child.exitCode !== null || child.signalCode !== null) this.children.delete(child); }); }
  private async build(pending: Pending): Promise<void> { try { if (this.stopped) throw new Error("Camille development cache build cancelled"); const { app, fingerprint } = pending; this.onState(app.id, "building"); const staging = await this.store.createStaging(app.id); await this.runBuild(app); if (this.stopped) throw new Error("Camille development cache build cancelled"); const dist = path.join(this.project.root, app.source, "dist"); const remoteEntry = await readDevelopmentRemoteEntry(this.project, app); const origin = `${this.gatewayOrigin()}/remotes/${app.id}/${fingerprint}`; const manifest = await createDevelopmentManifest(this.project, app, origin); const entryType = manifest.entryType === "module" ? "module" : "html"; if (entryType === "html") await access(path.join(dist, "index.html"), constants.R_OK); await access(path.join(dist, remoteEntry), constants.R_OK); const valid = validateIntegratedManifest(manifest); if (!valid.ok) throw new Error(`${app.id}: generated cache manifest is invalid`); await copyArtifact(dist, staging); await writeFile(path.join(staging, "artifact", "camille.manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`); const entry = await this.store.promote(app.id, fingerprint, staging, remoteEntry, entryType); const result = { appId: app.id, fingerprint, artifactDirectory: this.store.artifactPath(app.id, entry), manifestPath: path.join(this.store.artifactPath(app.id, entry), "camille.manifest.json"), source: "built" as const, entry }; this.onState(app.id, "cached"); pending.resolve(result); } catch (error) { pending.reject(error); } }
}
