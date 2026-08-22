import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "../../..");
const apps = [
  { id: "@camille/framework-demo-users", directory: "apps/framework-demo-react-subapp", remoteName: "frameworkDemoUsers" },
  { id: "@camille/framework-demo-operations", directory: "apps/framework-demo-vue-subapp", remoteName: "frameworkDemoOperations" }
];

test("framework demo subapps publish valid federation remote artifacts", async () => {
  for (const app of apps) {
    const directory = path.join(root, app.directory);
    await assert.rejects(access(path.join(directory, "src", "remote-entry.ts")), /ENOENT/);
    const manifest = JSON.parse(await readFile(path.join(directory, "camille.manifest.json"), "utf8"));
    assert.equal(manifest.entryType, "html");
    assert.equal(manifest.federation.remoteEntry, "remoteEntry.js");
    assert.equal(manifest.federation.remoteName, app.remoteName);
    assert.equal(manifest.federation.exposedModule, "./microapp");
    assert.equal(manifest.federation.remoteType, "module");
    await run("pnpm", ["--filter", app.id, "build"], { cwd: root });
    await access(path.join(directory, "dist", "index.html"));
    assert.ok((await stat(path.join(directory, "dist", "remoteEntry.js"))).size > 0, "remote entry must retain the federation container exports");
  }
});
