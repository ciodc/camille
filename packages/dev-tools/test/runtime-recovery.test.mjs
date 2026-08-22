import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { DevelopmentCacheStore } from "../dist/cache/store.js";
import { parseProductionTarget, runCamilleDevCli } from "../dist/cli.js";

const fixtureRoot = () => mkdtemp(path.join(os.tmpdir(), "camille-dev-recovery-"));

test("build requires exactly one named production target", () => {
  assert.throws(
    () => parseProductionTarget(["build"]),
    /requires exactly one of --app <application-id> or --host/
  );
  assert.deepEqual(
    parseProductionTarget(["build", "--app", "users"]),
    { kind: "app", id: "users" }
  );
  assert.deepEqual(parseProductionTarget(["--app=users"]), { kind: "app", id: "users" });
  assert.deepEqual(
    parseProductionTarget(["build", "--host", "--project-root", "/workspace"]),
    { kind: "host" }
  );
  assert.deepEqual(
    parseProductionTarget(["build", "--app", "users", "--project-root", "/workspace"]),
    { kind: "app", id: "users" }
  );
  for (const args of [["build", "--host", "--app=users"], ["build", "--app", "users", "--host=admin"]]) {
    assert.throws(
      () => parseProductionTarget(args),
      /requires exactly one of --app <application-id> or --host/
    );
  }
  for (const args of [["build", "--host", "--project-root"], ["build", "--host", "--unexpected"]]) {
    assert.throws(
      () => parseProductionTarget(args),
      /requires exactly one of --app <application-id> or --host/
    );
  }
});

test("CLI rejects unknown options and the executable delegates to compiled source", async () => {
  await assert.rejects(runCamilleDevCli(["all", "--unexpected"]), /Unknown option: --unexpected/);
  const directResult = spawnSync(process.execPath, [new URL("../bin/camille-dev.mjs", import.meta.url).pathname, "not-a-command"], { encoding: "utf8" });
  assert.equal(directResult.status, 1);
  assert.match(directResult.stderr, /Usage: camille-dev/);
});

test("cache open removes entries whose promoted artifacts are missing", async () => {
  const root = await fixtureRoot();
  try {
    const store = await DevelopmentCacheStore.open(root, 1024 * 1024);
    const staging = await store.createStaging("users");
    const artifact = path.join(staging, "artifact");
    await mkdir(artifact, { recursive: true });
    await Promise.all([
      writeFile(path.join(artifact, "index.html"), "index"),
      writeFile(path.join(artifact, "remoteEntry.js"), "remote"),
      writeFile(path.join(artifact, "camille.manifest.json"), "{}"),
    ]);
    const entry = await store.promote("users", "fingerprint", staging);
    await rm(store.artifactPath("users", entry), { recursive: true, force: true });

    const reopened = await DevelopmentCacheStore.open(root, 1024 * 1024);
    assert.equal(reopened.lookup("users", "fingerprint"), undefined);
    assert.equal(reopened.lastGood("users"), undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("only one development coordinator can lock a project", async () => {
  const root = await fixtureRoot();
  try {
    const session = await import("../dist/session.js");
    assert.equal(typeof session.acquireDevelopmentSessionLock, "function");
    const release = await session.acquireDevelopmentSessionLock(root);
    await assert.rejects(session.acquireDevelopmentSessionLock(root), /already running/);
    await release();
    const releaseAgain = await session.acquireDevelopmentSessionLock(root);
    await releaseAgain();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("waitForExit resolves when a child already exited", async () => {
  const orchestrator = await import("../dist/orchestrator.js");
  assert.equal(typeof orchestrator.waitForExit, "function");
  const exitedChild = { exitCode: 0, signalCode: null, once: () => assert.fail("must not attach a close listener") };
  await orchestrator.waitForExit([exitedChild]);
});

test("development signal handlers are removed after a session", async () => {
  const { installDevelopmentSignalHandlers } = await import("../dist/orchestrator.js");
  const registered = [];
  const removed = [];
  const processLike = {
    once(signal, listener) { registered.push([signal, listener]); },
    removeListener(signal, listener) { removed.push([signal, listener]); },
  };
  const dispose = installDevelopmentSignalHandlers(async () => undefined, processLike);
  dispose();
  assert.deepEqual(registered.map(([signal]) => signal), ["SIGINT", "SIGTERM"]);
  assert.deepEqual(removed.map(([signal]) => signal), ["SIGINT", "SIGTERM"]);
});
