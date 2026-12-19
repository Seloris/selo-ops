#!/usr/bin/env node
// Lifts a stale Claude Code lock off a worktree before a landing removes it (rules-landing.md, The landing, step 4).
// Claude Code locks the worktrees it creates with the reason `claude session {name} (pid N)`; a session that ended
// without unlocking leaves `git worktree remove` refused. Run from the main checkout: `node worktree-unlock.mjs {path}`.
// The lock goes (`git worktree unlock`, never --force) only when all hold: its reason is exactly Claude Code's; that
// pid is not running; no live Claude session has its cwd in the worktree (~/.claude/sessions/*.json, a session
// resumed later has a new pid; that folder unreadable: kept); and, when the selo-feed export exists
// (~/.claude/selo/sessions/), none of its entries rooted there is still not `ended`. A hand lock is never touched.
// SELO_CLAUDE_HOME replaces ~/.claude (tests). Prints one line; exit 0 unless bad arguments or a git error.
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CLAUDE_LOCK = /^claude session .+ \(pid (\d+)\)$/;

export const normalize = (p) => {
  const n = String(p).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? n.toLowerCase() : n;
};

const inside = (p, root) => {
  const n = normalize(p);
  return n === root || n.startsWith(root + "/");
};

export const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return true; // cannot prove it ended
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH"; // EPERM: running, owned by someone else
  }
};

const jsonFiles = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(dir, f), "utf8"));
      } catch {
        return null; // a file being written, or not a session
      }
    })
    .filter(Boolean);

// The reason to keep the lock, or null when no live session can be found in the worktree.
export const liveSession = (root, home) => {
  let sessions;
  try {
    sessions = jsonFiles(join(home, "sessions"));
  } catch {
    return `${join(home, "sessions")} unreadable, cannot prove the session ended`;
  }
  const live = sessions.find((s) => s.cwd && inside(s.cwd, root) && alive(s.pid));
  if (live) return `a live Claude session (pid ${live.pid}) runs in it`;
  let feed = [];
  try {
    feed = jsonFiles(join(home, "selo", "sessions"));
  } catch {
    // no selo-feed export: optional
  }
  const open = feed.find((s) => s.root && inside(s.root, root) && s.status !== "ended");
  if (open) return `selo session ${open.sessionId ?? "?"} is ${open.status ?? "not ended"} there`;
  return null;
};

export const worktreeUnlock = (path, { cwd = process.cwd(), home = process.env.SELO_CLAUDE_HOME || join(homedir(), ".claude") } = {}) => {
  const full = resolve(cwd, path);
  let real = full;
  try {
    real = realpathSync.native(full); // git lists long, resolved paths
  } catch {
    // gone from disk: git still lists it
  }
  const root = normalize(real);
  const porcelain = execFileSync("git", ["worktree", "list", "--porcelain"], { cwd, encoding: "utf8" });
  const entry = porcelain.split(/\r?\n\r?\n/).map((b) => b.split(/\r?\n/)).find((lines) => lines[0]?.startsWith("worktree ") && normalize(lines[0].slice(9)) === root);
  if (!entry) throw new Error(`not a worktree of this repository: ${path}`);
  const lock = entry.find((l) => l === "locked" || l.startsWith("locked "));
  if (!lock) return { unlocked: false, message: `not locked: ${path}` };
  const reason = lock.slice(7);
  const match = CLAUDE_LOCK.exec(reason);
  if (!match) return { unlocked: false, message: `kept: lock not Claude Code's (${reason || "no reason"}): ${path}` };
  const pid = Number(match[1]);
  if (alive(pid)) return { unlocked: false, message: `kept: pid ${pid} of the lock is running: ${path}` };
  const why = liveSession(root, home);
  if (why) return { unlocked: false, message: `kept: ${why}: ${path}` };
  execFileSync("git", ["worktree", "unlock", path], { cwd, stdio: ["ignore", "ignore", "pipe"] });
  return { unlocked: true, message: `unlocked: stale lock "${reason}" (pid ${pid} ended, no live session): ${path}` };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [path, ...rest] = process.argv.slice(2);
  if (!path || rest.length) {
    process.stderr.write("usage: node worktree-unlock.mjs {worktree path}\n");
    process.exit(2);
  }
  try {
    process.stdout.write(worktreeUnlock(path).message + "\n");
  } catch (e) {
    process.stderr.write(`worktree-unlock: ${e.stderr?.toString().trim() || e.message}\n`);
    process.exit(1);
  }
}
