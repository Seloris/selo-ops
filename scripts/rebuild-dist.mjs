#!/usr/bin/env node
// Rebuilds what the desktop app runs once commits land on main (the `.githooks` call it): `api/dist`, `web/dist`,
// and the MSI (copied to `dist/`) when `desktop/` changed. Runs detached; one build at a time, a commit arriving
// during a build queues one more. Log: `.claude/local/rebuild.log`.
// `node scripts/rebuild-dist.mjs --force` rebuilds all three, whatever changed.
// shortcut: builds the main checkout's working tree, other sessions' uncommitted edits included; a clean worktree of main once that bites.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, closeSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const local = join(root, ".claude", "local");
const lockFile = join(local, "rebuild.lock");
const pendingFile = join(local, "rebuild.pending");
const stateFile = join(local, "rebuild-state.json");
const logFile = join(local, "rebuild.log");
const msiDir = join(root, "desktop", "src-tauri", "target", "release", "bundle", "msi");

const targets = [
  // --noEmitOnError: a type error keeps the previous dist instead of emitting a broken one.
  { name: "api", command: "npx tsc -p tsconfig.build.json --noEmitOnError" },
  // The header shows the root VERSION (app FR-03): a landing that only bumps it rebuilds the web too.
  { name: "web", command: "npm run build", also: ["VERSION"] },
  { name: "desktop", command: "npx tauri build", after: copyMsi },
];

const args = process.argv.slice(2);
mkdirSync(local, { recursive: true });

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
  } while (existsSync(pendingFile));
} finally {
  rmSync(lockFile, { force: true });
}

function rebuild() {
  const head = git("rev-parse", "refs/heads/main");
  const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
  // `app` FR-22: the targets left behind, which Selo Ops shows; `since` kept while the reason stays the same.
  state.pending ??= {};
  const block = (name, reason) => {
    const was = state.pending[name];
    state.pending[name] = { reason, since: was?.reason === reason ? was.since : new Date().toISOString(), commit: head };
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
    log(`${target.name}: building ${head.slice(0, 7)}`);
    const fd = openSync(logFile, "a");
    const run = spawnSync(target.command, { cwd: dir, shell: true, stdio: ["ignore", fd, fd], windowsHide: true });
    closeSync(fd);
    if (run.status !== 0) {
      log(`${target.name}: FAILED (exit ${run.status}), previous build kept`);
      block(target.name, "failed");
      continue;
    }
    target.after?.();
    state[target.name] = head;
    delete state.pending[target.name];
    save(state);
    log(`${target.name}: done`);
  }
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

function copyMsi() {
  const msi = readdirSync(msiDir).find((file) => file.endsWith(".msi"));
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
