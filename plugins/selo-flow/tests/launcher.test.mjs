import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { killTree } from "../scripts/run.mjs";
import { project, slotFile, start, stopRun, waitFree } from "./fixtures/run-project.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const launcher = join(here, "..", "templates", "selo-run.mjs");

test("selo-run.mjs: finds the plugin installed for the project in installed_plugins.json and runs run.mjs", { timeout: 60000 }, async () => {
  const { dir, base } = await project();
  const config = mkdtempSync(join(tmpdir(), "selo-config-"));
  const pids = [];
  try {
    writeFileSync(join(dir, "selo-run.mjs"), readFileSync(launcher, "utf8"));
    mkdirSync(join(config, "plugins"));
    const installPath = join(here, "..");
    const plugins = { "selo-flow@selo": [{ scope: "project", projectPath: dir.replace(/\//g, "\\"), installPath }] };
    writeFileSync(join(config, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins }));
    const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
    delete env.SELO_PLUGIN_ROOT;
    const { child, run } = await start(dir, join(dir, "selo-run.mjs"), env);
    pids.push(child.pid);
    assert.equal(run.components[0].url, `http://localhost:${base}`);
    stopRun(dir);
    assert.ok(await waitFree(base));

    writeFileSync(join(config, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: {} }));
    assert.throws(() => execFileSync(process.execPath, [join(dir, "selo-run.mjs")], { cwd: dir, env, stdio: "pipe" }), /selo is not installed/);
  } finally {
    for (const pid of pids) killTree(pid);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(config, { recursive: true, force: true });
  }
});

test("selo-run.mjs in a detached project's .selo/: runs the checkout around it, on its slot", { timeout: 60000 }, async () => {
  const { dir, base } = await project();
  const pids = [];
  try {
    mkdirSync(join(dir, ".selo", "components"), { recursive: true });
    renameSync(join(dir, "selo.yaml"), join(dir, ".selo", "selo.yaml"));
    renameSync(join(dir, "srv", "CLAUDE.md"), join(dir, ".selo", "components", "srv.md"));
    writeFileSync(join(dir, ".selo", "selo-run.mjs"), readFileSync(launcher, "utf8"));
    const env = { ...process.env, SELO_PLUGIN_ROOT: join(here, "..") };
    const { child, run } = await start(dir, join(dir, ".selo", "selo-run.mjs"), env);
    pids.push(child.pid);
    assert.equal(run.components[0].url, `http://localhost:${base}`);
    assert.equal(slotFile(dir, run.slot).root.toLowerCase(), dir.replace(/\\/g, "/").toLowerCase(), "the slot is the checkout's");
    stopRun(dir);
    assert.ok(await waitFree(base));
  } finally {
    for (const pid of pids) killTree(pid);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("selo-run.mjs in a shared companion's project folder .selo/{folder}/: runs the checkout around it", { timeout: 60000 }, async () => {
  const { dir, base } = await project();
  const pids = [];
  try {
    const home = join(dir, ".selo", "cookies");
    mkdirSync(join(home, "components"), { recursive: true });
    renameSync(join(dir, "selo.yaml"), join(home, "selo.yaml"));
    renameSync(join(dir, "srv", "CLAUDE.md"), join(home, "components", "srv.md"));
    writeFileSync(join(home, "selo-run.mjs"), readFileSync(launcher, "utf8"));
    const env = { ...process.env, SELO_PLUGIN_ROOT: join(here, "..") };
    const { child, run } = await start(dir, join(home, "selo-run.mjs"), env);
    pids.push(child.pid);
    assert.equal(run.components[0].url, `http://localhost:${base}`);
    assert.equal(slotFile(dir, run.slot).root.toLowerCase(), dir.replace(/\\/g, "/").toLowerCase(), "the slot is the checkout's");
    stopRun(dir);
    assert.ok(await waitFree(base));
  } finally {
    for (const pid of pids) killTree(pid);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("selo-run.mjs in a home in the vault's Artefacts/{folder}: run from the project's root, runs that checkout", { timeout: 60000 }, async () => {
  const { dir: given, base } = await project();
  const dir = realpathSync.native(given); // git names the checkout in its long form (the 8.3 temp folder aside)
  const vault = mkdtempSync(join(tmpdir(), "selo-vault-"));
  const pids = [];
  try {
    execFileSync("git", ["init", "-q"], { cwd: vault });
    const home = join(vault, "Artefacts", "cookies");
    mkdirSync(join(home, "components"), { recursive: true });
    renameSync(join(dir, "selo.yaml"), join(home, "selo.yaml"));
    renameSync(join(dir, "srv", "CLAUDE.md"), join(home, "components", "srv.md"));
    writeFileSync(join(home, "selo-run.mjs"), readFileSync(launcher, "utf8"));
    mkdirSync(join(dir, ".git", "selo"), { recursive: true });
    writeFileSync(join(dir, ".git", "selo", "home.json"), JSON.stringify({ vault, folder: "cookies" }));
    const env = { ...process.env, SELO_PLUGIN_ROOT: join(here, "..") };
    for (const cwd of [vault, tmpdir()]) {
      const other = spawnSync(process.execPath, [join(home, "selo-run.mjs"), "--status"], { cwd, env, encoding: "utf8" });
      assert.equal(other.status, 1, `${cwd}: a checkout that records no such home is never run`);
      assert.match(other.stderr, /is the selo home of a project in the vault: run it from that project's base checkout/);
    }
    const { child, run } = await start(dir, join(home, "selo-run.mjs"), env);
    pids.push(child.pid);
    assert.equal(run.components[0].url, `http://localhost:${base}`);
    assert.equal(slotFile(dir, run.slot).root.toLowerCase(), dir.replace(/\\/g, "/").toLowerCase(), "the slot is the checkout's");
    stopRun(dir);
    assert.ok(await waitFree(base));
  } finally {
    for (const pid of pids) killTree(pid);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    rmSync(vault, { recursive: true, force: true });
  }
});
