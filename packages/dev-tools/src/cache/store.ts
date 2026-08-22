import { randomUUID } from "node:crypto";
import { access, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export interface CacheEntry { fingerprint: string; createdAt: string; lastAccessedAt: string; sizeBytes: number; relativePath: string; remoteEntry?: string; entryType?: "html" | "module" }
interface CacheIndex { formatVersion: 1; applications: Record<string, { desiredFingerprint: string; lastGoodFingerprint?: string; entries: Record<string, CacheEntry> }> }

const emptyIndex = (): CacheIndex => ({ formatVersion: 1, applications: {} });
const sizeOf = async (directory: string): Promise<number> => {
  let total = 0; for (const entry of await readdir(directory, { withFileTypes: true })) { const file = path.join(directory, entry.name); total += entry.isDirectory() ? await sizeOf(file) : (await stat(file)).size; } return total;
};

export class DevelopmentCacheStore {
  private index: CacheIndex = emptyIndex();
  private readonly cacheRoot: string;
  private readonly indexFile: string;
  private mutation: Promise<void> = Promise.resolve();
  private constructor(private readonly root: string, private readonly maxBytes: number, directory: string) { this.cacheRoot = path.resolve(root, directory, "v1"); this.indexFile = path.join(this.cacheRoot, "index.json"); }
  static async open(root: string, maxBytes: number, directory = ".camille/cache/dev-remotes"): Promise<DevelopmentCacheStore> {
    const store = new DevelopmentCacheStore(root, maxBytes, directory); await mkdir(store.cacheRoot, { recursive: true });
    try { const parsed = JSON.parse(await readFile(store.indexFile, "utf8")) as CacheIndex; if (parsed.formatVersion === 1 && parsed.applications) store.index = parsed; } catch { /* fresh or corrupted cache */ }
    if (await store.removeMissingArtifacts()) await store.writeIndex();
    return store;
  }
  private entryPath(appId: string, entry: CacheEntry): string { const resolved = path.resolve(this.cacheRoot, entry.relativePath); if (!resolved.startsWith(`${this.cacheRoot}${path.sep}`)) throw new Error(`${appId}: cache entry escapes the configured cache directory`); return resolved; }
  private serialize<T>(operation: () => Promise<T>): Promise<T> { const result = this.mutation.then(operation, operation); this.mutation = result.then(() => undefined, () => undefined); return result; }
  lookup(appId: string, fingerprint: string): CacheEntry | undefined { return this.index.applications[appId]?.entries[fingerprint]; }
  lastGood(appId: string): CacheEntry | undefined { const app = this.index.applications[appId]; return app?.lastGoodFingerprint ? app.entries[app.lastGoodFingerprint] : undefined; }
  artifactPath(appId: string, entry: CacheEntry): string { return path.join(this.entryPath(appId, entry), "artifact"); }
  async touch(appId: string, fingerprint: string): Promise<void> { await this.serialize(async () => { const entry = this.lookup(appId, fingerprint); if (!entry) return; entry.lastAccessedAt = new Date().toISOString(); await this.writeIndex(); }); }
  async createStaging(appId: string): Promise<string> { const base = path.join(this.root, ".camille", "tmp"); await mkdir(base, { recursive: true }); return mkdtemp(path.join(base, `${appId}-`)); }
  async promote(appId: string, fingerprint: string, staging: string, remoteEntry = "remoteEntry.js", entryType: "html" | "module" = "html"): Promise<CacheEntry> {
    const finalDirectory = path.join(this.cacheRoot, appId, fingerprint); await mkdir(path.dirname(finalDirectory), { recursive: true }); await rm(finalDirectory, { recursive: true, force: true }); await rename(staging, finalDirectory);
    const entry: CacheEntry = { fingerprint, createdAt: new Date().toISOString(), lastAccessedAt: new Date().toISOString(), sizeBytes: await sizeOf(finalDirectory), relativePath: path.relative(this.cacheRoot, finalDirectory), remoteEntry, entryType };
    return this.serialize(async () => { const app = this.index.applications[appId] ?? { desiredFingerprint: fingerprint, entries: {} }; app.desiredFingerprint = fingerprint; app.lastGoodFingerprint = fingerprint; app.entries[fingerprint] = entry; this.index.applications[appId] = app; await this.pruneUnlocked(); await this.writeIndex(); return entry; });
  }
  setDesired(appId: string, fingerprint: string): void { const app = this.index.applications[appId] ?? { desiredFingerprint: fingerprint, entries: {} }; app.desiredFingerprint = fingerprint; this.index.applications[appId] = app; }
  async save(): Promise<void> { await this.serialize(() => this.writeIndex()); }
  async clear(): Promise<void> { await this.serialize(async () => { await rm(this.cacheRoot, { recursive: true, force: true }); await mkdir(this.cacheRoot, { recursive: true }); this.index = emptyIndex(); }); }
  summary(): { applications: number; entries: number; sizeBytes: number } { const entries = Object.values(this.index.applications).flatMap((application) => Object.values(application.entries)); return { applications: Object.keys(this.index.applications).length, entries: entries.length, sizeBytes: entries.reduce((total, entry) => total + entry.sizeBytes, 0) }; }
  async prune(): Promise<void> { await this.serialize(async () => { await this.pruneUnlocked(); await this.writeIndex(); }); }
  private async removeMissingArtifacts(): Promise<boolean> {
    let changed = false;
    for (const [appId, app] of Object.entries(this.index.applications)) {
      for (const [fingerprint, entry] of Object.entries(app.entries)) {
        const artifact = this.artifactPath(appId, entry);
        try {
          const required = [access(path.join(artifact, entry.remoteEntry ?? "remoteEntry.js")), access(path.join(artifact, "camille.manifest.json"))];
          if (entry.entryType !== "module") required.push(access(path.join(artifact, "index.html")));
          await Promise.all(required);
        }
        catch { delete app.entries[fingerprint]; await rm(this.entryPath(appId, entry), { recursive: true, force: true }); changed = true; }
      }
      if (app.lastGoodFingerprint && !app.entries[app.lastGoodFingerprint]) {
        app.lastGoodFingerprint = Object.values(app.entries).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.fingerprint;
        changed = true;
      }
    }
    return changed;
  }
  private async pruneUnlocked(): Promise<void> {
    const protectedEntries = new Set<string>(); for (const [appId, app] of Object.entries(this.index.applications)) { if (app.desiredFingerprint) protectedEntries.add(`${appId}:${app.desiredFingerprint}`); if (app.lastGoodFingerprint) protectedEntries.add(`${appId}:${app.lastGoodFingerprint}`); }
    const all = Object.entries(this.index.applications).flatMap(([appId, app]) => Object.values(app.entries).map((entry) => ({ appId, entry })));
    let total = all.reduce((sum, item) => sum + item.entry.sizeBytes, 0); for (const item of all.sort((a, b) => a.entry.lastAccessedAt.localeCompare(b.entry.lastAccessedAt))) { if (total <= this.maxBytes || protectedEntries.has(`${item.appId}:${item.entry.fingerprint}`)) continue; await rm(this.entryPath(item.appId, item.entry), { recursive: true, force: true }); delete this.index.applications[item.appId]!.entries[item.entry.fingerprint]; total -= item.entry.sizeBytes; }
  }
  private async writeIndex(): Promise<void> { const temporary = `${this.indexFile}.${process.pid}.${randomUUID()}.tmp`; try { await writeFile(temporary, `${JSON.stringify(this.index, null, 2)}\n`); await rename(temporary, this.indexFile); } finally { await rm(temporary, { force: true }); } }
}

export const copyArtifact = async (source: string, staging: string): Promise<void> => { await cp(source, path.join(staging, "artifact"), { recursive: true }); };
