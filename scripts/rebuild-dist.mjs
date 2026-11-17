#!/usr/bin/env node
// Rebuilds what the desktop app runs once commits land on main (the `.githooks` call it): `api/dist`, `web/dist`,
// and the MSI (copied to `dist/`) when `desktop/` changed. Runs detached; one build at a time, a commit arriving
// during a build queues one more. Log: `.claude/local/rebuild.log`.
// `node scripts/rebuild-dist.mjs --force` rebuilds all three, whatever changed.
// shortcut: builds the main checkout's working tree, other sessions' uncommitted edits included; a clean worktree of main once that bites.
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync, closeSync } from "node:fs";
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
  { name: "web", command: "npm run build" },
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
  for (const target of targets) {
    const built = state[target.name];
    const dir = join(root, target.name);
    if (built && !changed(built, head, target.name)) continue;
    if (!existsSync(join(dir, "node_modules")) || (built && changed(built, head, `${target.name}/package-lock.json`))) {
      log(`${target.name}: skipped, run \`npm ci\` in ${target.name}/ first`);
      continue;
    }
    log(`${target.name}: building ${head.slice(0, 7)}`);
    const fd = openSync(logFile, "a");
    const run = spawnSync(target.command, { cwd: dir, shell: true, stdio: ["ignore", fd, fd], windowsHide: true });
    closeSync(fd);
    if (run.status !== 0) {
      log(`${target.name}: FAILED (exit ${run.status}), previous build kept`);
      continue;
    }
    target.after?.();
    state[target.name] = head;
    writeFileSync(stateFile, JSON.stringify(state, null, 2));
    log(`${target.name}: done`);
  }
}

function copyMsi() {
  const msi = readdirSync(msiDir).find((file) => file.endsWith(".msi"));
  mkdirSync(join(root, "dist"), { recursive: true });
  copyFileSync(join(msiDir, msi), join(root, "dist", msi));
  log(`desktop: MSI ready, dist/${msi}`);
}

function changed(from, to, path) {
  return spawnSync("git", ["diff", "--quiet", from, to, "--", path], { cwd: root }).status !== 0;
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
