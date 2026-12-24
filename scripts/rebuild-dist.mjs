#!/usr/bin/env node
// Rebuilds what the desktop app runs once commits land on main (the `.githooks` call it): `api/dist` and `web/dist` side
// by side, then the MSI (copied to `dist/`) when `desktop/` changed, each after installing what a changed lockfile asks
// for. Runs detached; one run at a time, a commit arriving during it queues one more. First, the selo plugins installed,
// for the person or a project, in a version lower than this checkout's are updated by Claude Code (`project` BR-43).
// Log: `.claude/local/rebuild.log`.
// `node scripts/rebuild-dist.mjs --force` rebuilds all three, whatever changed.
// While `.claude/local/rebuild.hold` exists (a landing, `session` BR-56), a call only records `rebuild.pending`;
// the landing removes the hold and runs this script once at its end.
// shortcut: builds the main checkout's working tree, other sessions' uncommitted edits included; a clean worktree of main once that bites.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, closeSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const local = join(root, ".claude", "local");
const lockFile = join(local, "rebuild.lock");
const pendingFile = join(local, "rebuild.pending");
const holdFile = join(local, "rebuild.hold");
const stateFile = join(local, "rebuild-state.json");
const logFile = join(local, "rebuild.log");
const msiDir = join(root, "desktop", "src-tauri", "target", "release", "bundle", "msi");

const targets = [
  // --noEmitOnError: a type error keeps the previous dist instead of emitting a broken one.
  { name: "api", command: "npx tsc -p tsconfig.build.json --noEmitOnError" },
  // The header shows the root VERSION (app FR-03): a landing that only bumps it rebuilds the web too.
  { name: "web", command: "npm run build", also: ["VERSION"] },
  // The installer carries the root VERSION as MAJOR.MINOR.0 (`desktop` BR-02); a bump alone does not rebuild it.
  { name: "desktop", command: `npx tauri build --config "${join(local, "tauri-version.json")}"`, before: writeTauriVersion, after: copyMsi },
];

const args = process.argv.slice(2);

mkdirSync(local, { recursive: true });

if (held()) {
  writeFileSync(pendingFile, "");
  process.exit(0);
}

if (!args.includes("--run")) {
  // The hook must return at once: the build goes on in a detached process.
  spawn(process.execPath, [fileURLToPath(import.meta.url), "--run", ...args], { cwd: root, detached: true, stdio: "ignore", windowsHide: true }).unref();
  process.exit(0);
}

if (!takeLock()) {
  writeFileSync(pendingFile, "");
  process.exit(0);
}
try {
  if (args.includes("--force")) {
    rmSync(stateFile, { force: true });
    // Else tsc writes again only what changed, never a file missing from `dist`.
    rmSync(join(root, "api", "dist", ".tsbuildinfo"), { force: true });
  }
  do {
    rmSync(pendingFile, { force: true });
    await rebuild();
    // A hold written mid-build leaves the pending file to the train's end: never a half-landed main rebuilt.
  } while (existsSync(pendingFile) && !held());
} finally {
  rmSync(lockFile, { force: true });
}

async function rebuild() {
  const head = git("rev-parse", "refs/heads/main");
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
  // `app` FR-22: the targets left behind, which Selo Ops shows; `since` kept while the reason stays the same.
  state.pending ??= {};
  // A failure also keeps its own time, exit code (null when no command ran) and last lines, which Selo Ops shows.
  const block = (name, reason, { exitCode, lines }) => {
    const was = state.pending[name];
    const now = new Date().toISOString();
    state.pending[name] = { reason, since: was?.reason === reason ? was.since : now, commit: head, failure: { at: now, exitCode, lines } };
    save(state);
  };
  const unblock = (name) => {
    if (!state.pending[name]) return;
    delete state.pending[name];
    save(state);
  };
  const failure = updatePlugins();
  if (failure) block("plugins", "failed", failure);
  else unblock("plugins");
  const build = async (target) => {
    const built = state[target.name];
    const dir = join(root, target.name);
    if (built && !changed(built, head, target.name, ...(target.also ?? []))) return unblock(target.name);
    if (!existsSync(join(dir, "node_modules")) || ((!built || changed(built, head, `${target.name}/package-lock.json`)) && !installed(dir))) {
      const run = await install(target.name, dir);
      if (run.exitCode !== 0) {
        log(`${target.name}: skipped, \`npm install --no-save\` failed in ${target.name}/ (exit ${run.exitCode ?? run.signal})`);
        return block(target.name, "install", run);
      }
    }
    // Read once per target: a landing during the build must not split the version it was built and recorded with.
    const version = readFileSync(join(root, "VERSION"), "utf8").trim();
    const refused = target.before?.(version);
    if (refused) {
      log(refused);
      return block(target.name, "failed", { exitCode: null, lines: [refused] });
    }
    log(`${target.name}: building ${head.slice(0, 7)}`);
    const run = await execute(target.name, target.command, dir);
    if (run.exitCode !== 0) {
      log(`${target.name}: FAILED (exit ${run.exitCode ?? run.signal}), previous build kept`);
      return block(target.name, "failed", run);
    }
    const missing = target.after?.(version);
    if (missing) {
      log(missing);
      return block(target.name, "failed", { exitCode: null, lines: [missing] });
    }
    state[target.name] = head;
    // `app` FR-27: the VERSION this target was built with, which Selo Ops' update badge compares with what runs.
    (state.versions ??= {})[target.name] = version;
    delete state.pending[target.name];
    save(state);
    log(`${target.name}: done`);
  };
  const [api, web, desktop] = targets;
  // Both ended before an error of one goes up: the lock is never freed over a build still running.
  const broken = (await Promise.allSettled([build(api), build(web)])).find((r) => r.status === "rejected");
  if (broken) throw broken.reason;
  await build(desktop);
}

// Works while the app runs from this `node_modules`, where `npm ci`, which empties it first, does not. Run again when a
// landing changed the lockfile meanwhile: `installed` would take the older packages for its own.
async function install(name, dir) {
  const lockfile = () => (existsSync(join(dir, "package-lock.json")) ? readFileSync(join(dir, "package-lock.json"), "utf8") : null);
  let before, run;
  do {
    before = lockfile();
    log(`${name}: installing its packages`);
    run = await execute(name, "npm install --no-save", dir);
  } while (run.exitCode === 0 && lockfile() !== before);
  return run;
}

// A target's command, its output in a file of its own (never a pipe, which a process it leaves behind would hold open),
// added whole to the log at its end: two builds run at once. The exit code is null when killed or never started.
function execute(name, command, cwd) {
  const file = join(local, `rebuild.${name}.log`);
  const fd = openSync(file, "w");
  const run = spawn(command, { cwd, shell: true, stdio: ["ignore", fd, fd], windowsHide: true });
  closeSync(fd);
  return new Promise((done) => {
    const end = (exitCode, signal, why) => {
      const output = readFileSync(file, "utf8");
      if (output) writeFileSync(logFile, output.endsWith("\n") ? output : `${output}\n`, { flag: "a" });
      done({ exitCode, signal, lines: [...lastLines(output), ...(why ? [why] : [])] });
    };
    run.once("error", (e) => end(null, "not started", e.message));
    run.once("exit", (code, signal) => end(code, signal, signal && `killed by ${signal}`));
  });
}

// `project` BR-43: every plugin behind updated from the « selo » marketplace; returns the failure, if any. Compared on each
// run, whatever the commit changed, so that a failed update is tried again after the next one.
// shortcut: Claude Code copies the checkout's working tree, other sessions' uncommitted edits included, as the builds do.
function updatePlugins() {
  const at = (p) => (p.folder ? ` in ${p.folder}` : "");
  try {
    const behind = pluginsBehind();
    if (!behind.length) return null;
    log(`plugins: updating ${behind.map((p) => `${p.name} ${p.installed} -> ${p.developed}${at(p)}`).join(", ")}`);
    const start = statSync(logFile).size;
    let exitCode = 0;
    // The installations Claude Code reads from the marketplace's folder: nothing to update, their entry keeps its version.
    const folderRead = new Set();
    const key = (p) => `${p.name} ${p.scope} ${p.folder}`;
    const commands = [{ args: ["marketplace", "update", "selo"], cwd: root }, ...behind.map((p) => ({ args: ["update", `${p.name}@selo`, "--scope", p.scope], cwd: p.folder ?? root, plugin: p }))];
    for (const { args, cwd, plugin } of commands) {
      const from = statSync(logFile).size;
      const fd = openSync(logFile, "a");
      // No shell, so that the timeout ends `claude` itself.
      const run = spawnSync(process.env.CLAUDE_BIN || "claude", ["plugin", ...args], { cwd, stdio: ["ignore", fd, fd], windowsHide: true, timeout: 120_000 });
      closeSync(fd);
      if (run.error) log(`claude plugin ${args.join(" ")}: ${run.error.message}`);
      if (run.status !== 0) exitCode = run.status;
      else if (plugin && lastLines(loggedSince(from)).some((line) => line.includes(`${plugin.name} is read from its folder`))) folderRead.add(key(plugin));
    }
    // The versions installed now decide, not the exit codes; the installations read from the folder aside.
    const lines = lastLines(loggedSince(start));
    const still = pluginsBehind().filter((p) => !folderRead.has(key(p))).map((p) => `${p.name}: ${p.installed} still installed${at(p)}, ${p.developed} developed`);
    if (!still.length) {
      log("plugins: done");
      return null;
    }
    log(`plugins: FAILED, ${still.join(", ")}`);
    return { exitCode, lines: [...lines, ...still] };
  } catch (e) {
    log(`plugins: FAILED, ${e.message}`);
    return { exitCode: null, lines: [e.message] };
  }
}

// The marketplace's plugins installed in a lower version than developed here, one entry per installation: the person's, and
// each project's (`folder`, where Claude Code finds it), left alone once its folder is gone; none, said in the log, when
// Claude Code's « selo » marketplace is not this checkout.
function pluginsBehind() {
  const config = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "plugins");
  const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null);
  const source = readJson(join(config, "known_marketplaces.json"))?.selo?.source;
  if (source?.source !== "directory" || !existsSync(source.path) || realpathSync.native(source.path) !== realpathSync.native(resolve(root))) {
    log("plugins: skipped, the « selo » marketplace is not this checkout");
    return [];
  }
  const installed = readJson(join(config, "installed_plugins.json"))?.plugins ?? {};
  return readJson(join(root, ".claude-plugin", "marketplace.json")).plugins.flatMap(({ name, source: folder }) => {
    const developed = readJson(join(root, folder, ".claude-plugin", "plugin.json"))?.version;
    return (installed[`${name}@selo`] ?? [])
      .filter((i) => i.scope === "user" || (/^(project|local)$/.test(i.scope) && i.projectPath && existsSync(i.projectPath)))
      .filter((i) => isLower(i.version, developed))
      .map((i) => ({ name, scope: i.scope, folder: i.scope === "user" ? null : i.projectPath, installed: i.version, developed }));
  });
}

// `project` BR-39: three numbers compared in turn; a version missing or of another form is never behind.
function isLower(a, b) {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v ?? "")?.slice(1).map(Number));
  if (!x || !y) return false;
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && x[i] < y[i];
}

// The log from an offset on.
function loggedSince(start) {
  const fd = openSync(logFile, "r");
  const output = Buffer.alloc(Math.max(0, statSync(logFile).size - start));
  readSync(fd, output, 0, output.length, start);
  closeSync(fd);
  return output.toString("utf8");
}

// The last 20 non-blank lines, colour codes stripped.
function lastLines(output) {
  return output
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== "")
    .slice(-20);
}

// A hold older than 2 hours is a dead train's: ignored.
function held() {
  return existsSync(holdFile) && Date.now() - statSync(holdFile).mtimeMs < 2 * 3600_000;
}

// The built commit never moves while a target waits or fails: an install at least as recent as the lockfile counts as current.
function installed(dir) {
  const done = join(dir, "node_modules", ".package-lock.json");
  if (!existsSync(join(dir, "package-lock.json"))) return true;
  return existsSync(done) && statSync(done).mtimeMs >= statSync(join(dir, "package-lock.json")).mtimeMs;
}

// Written to a temp file then renamed: the API never reads it half-written.
function save(state) {
  writeFileSync(`${stateFile}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${stateFile}.tmp`, stateFile);
}

// Tauri reads the version from this file (`--config`), so that tauri.conf.json stays as committed; a refusal returns its log line.
function writeTauriVersion(version) {
  if (!/^\d+\.\d+$/.test(version)) return `desktop: FAILED, VERSION « ${version} » is not MAJOR.MINOR`;
  writeFileSync(join(local, "tauri-version.json"), JSON.stringify({ version: `${version}.0` }));
}

// The installer just built, named after its version, never an older one left in the bundle folder; none returns its log line.
function copyMsi(version) {
  const msi = (existsSync(msiDir) ? readdirSync(msiDir) : []).find((file) => file.startsWith(`Selo Ops_${version}.0_`) && file.endsWith(".msi"));
  if (msi === undefined) return `desktop: FAILED, no Selo Ops_${version}.0_*.msi in ${msiDir}`;
  mkdirSync(join(root, "dist"), { recursive: true });
  copyFileSync(join(msiDir, msi), join(root, "dist", msi));
  log(`desktop: MSI ready, dist/${msi}`);
}

function changed(from, to, ...paths) {
  return spawnSync("git", ["diff", "--quiet", from, to, "--", ...paths], { cwd: root }).status !== 0;
}

function git(...gitArgs) {
  return spawnSync("git", gitArgs, { cwd: root, encoding: "utf8" }).stdout.trim();
}

// A lock left by a dead process (a reboot mid-build) is taken over.
function takeLock() {
  try {
    writeFileSync(lockFile, String(process.pid), { flag: "wx" });
    return true;
  } catch {
    const pid = Number(readFileSync(lockFile, "utf8"));
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      writeFileSync(lockFile, String(process.pid));
      return true;
    }
  }
}

function log(line) {
  writeFileSync(logFile, `${new Date().toISOString()} ${line}\n`, { flag: "a" });
}
