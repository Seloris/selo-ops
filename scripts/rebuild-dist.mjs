#!/usr/bin/env node
// Rebuilds what the desktop app runs once commits land on main (the `.githooks` call it): `api/dist`, `web/dist`,
// and the MSI (copied to `dist/`) when `desktop/` changed. Runs detached; one build at a time, a commit arriving
// during a build queues one more. Log: `.claude/local/rebuild.log`.
// `node scripts/rebuild-dist.mjs --force` rebuilds all three, whatever changed.
// `node scripts/rebuild-dist.mjs --check` typechecks the api and the web of this checkout, in the foreground, nothing
// written: a landing runs it on its squashed result before its commit (`session` BR-65).
// While `.claude/local/rebuild.hold` exists (a release train, `session` BR-56), a call only records `rebuild.pending`;
// the train removes the hold and runs this script once at its end.
// shortcut: builds the main checkout's working tree, other sessions' uncommitted edits included; a clean worktree of main once that bites.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, closeSync } from "node:fs";
import { dirname, join } from "node:path";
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

// `session` BR-65: what the builds type-check, never their output (`api/dist`, `web/dist`: what the desktop app serves).
// A target with no TypeScript installed is not checked, never a failure: its install is the rebuild's own blocker.
if (args.includes("--check")) {
  const checks = [
    { name: "api", args: ["-p", "tsconfig.build.json", "--noEmit"] },
    { name: "web", args: ["-b"] },
  ];
  let failed = false;
  for (const { name, args: tscArgs } of checks) {
    const tsc = join(root, name, "node_modules", "typescript", "bin", "tsc");
    if (!existsSync(tsc)) {
      console.log(`${name}: not checked, run \`npm ci\` in ${name}/ first`);
      continue;
    }
    const ok = spawnSync(process.execPath, [tsc, ...tscArgs], { cwd: join(root, name), stdio: "inherit", windowsHide: true }).status === 0;
    console.log(`${name}: ${ok ? "ok" : "FAILED"}`);
    failed ||= !ok;
  }
  process.exit(failed ? 1 : 0);
}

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
  if (args.includes("--force")) rmSync(stateFile, { force: true });
  do {
    rmSync(pendingFile, { force: true });
    rebuild();
    // A hold written mid-build leaves the pending file to the train's end: never a half-landed main rebuilt.
  } while (existsSync(pendingFile) && !held());
} finally {
  rmSync(lockFile, { force: true });
}

function rebuild() {
  const head = git("rev-parse", "refs/heads/main");
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
  // `app` FR-22: the targets left behind, which Selo Ops shows; `since` kept while the reason stays the same.
  state.pending ??= {};
  // A failure also keeps its own time, exit code (null when no command ran) and last lines, which Selo Ops shows.
  const block = (name, reason, failure) => {
    const was = state.pending[name];
    const now = new Date().toISOString();
    state.pending[name] = { reason, since: was?.reason === reason ? was.since : now, commit: head, ...(failure && { failure: { at: now, ...failure } }) };
    save(state);
  };
  for (const target of targets) {
    const built = state[target.name];
    const dir = join(root, target.name);
    if (built && !changed(built, head, target.name, ...(target.also ?? []))) {
      if (state.pending[target.name]) {
        delete state.pending[target.name];
        save(state);
      }
      continue;
    }
    if (!existsSync(join(dir, "node_modules")) || (built && changed(built, head, `${target.name}/package-lock.json`) && !installed(dir))) {
      log(`${target.name}: skipped, run \`npm ci\` in ${target.name}/ first`);
      block(target.name, "install");
      continue;
    }
    // Read once per target: a landing during the build must not split the version it was built and recorded with.
    const version = readFileSync(join(root, "VERSION"), "utf8").trim();
    const refused = target.before?.(version);
    if (refused) {
      log(refused);
      block(target.name, "failed", { exitCode: null, lines: [refused] });
      continue;
    }
    log(`${target.name}: building ${head.slice(0, 7)}`);
    const start = statSync(logFile).size;
    const fd = openSync(logFile, "a");
    const run = spawnSync(target.command, { cwd: dir, shell: true, stdio: ["ignore", fd, fd], windowsHide: true });
    closeSync(fd);
    if (run.status !== 0) {
      // A build killed by a signal has no status: its signal ends the lines, its code left out.
      const lines = [...lastLines(start), ...(run.signal ? [`killed by ${run.signal}`] : [])];
      log(`${target.name}: FAILED (exit ${run.status ?? run.signal}), previous build kept`);
      block(target.name, "failed", { exitCode: run.status, lines });
      continue;
    }
    const missing = target.after?.(version);
    if (missing) {
      log(missing);
      block(target.name, "failed", { exitCode: null, lines: [missing] });
      continue;
    }
    state[target.name] = head;
    // `app` FR-27: the VERSION this target was built with, which Selo Ops' update badge compares with what runs.
    (state.versions ??= {})[target.name] = version;
    delete state.pending[target.name];
    save(state);
    log(`${target.name}: done`);
  }
}

// The build's own output, from its log offset: the last 20 non-blank lines, colour codes stripped.
function lastLines(start) {
  const fd = openSync(logFile, "r");
  const output = Buffer.alloc(Math.max(0, statSync(logFile).size - start));
  readSync(fd, output, 0, output.length, start);
  closeSync(fd);
  return output
    .toString("utf8")
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim() !== "")
    .slice(-20);
}

// A hold older than 2 hours is a dead train's: ignored.
function held() {
  return existsSync(holdFile) && Date.now() - statSync(holdFile).mtimeMs < 2 * 3600_000;
}

// The built commit never moves while a target is skipped: an install at least as recent as the lockfile counts as current.
function installed(dir) {
  const done = join(dir, "node_modules", ".package-lock.json");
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
