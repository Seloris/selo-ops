import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "worktree-unlock.mjs");

const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" });

// A pid that surely ended: a short child process, awaited.
const deadPid = () =>
  new Promise((done) => {
    const child = spawn(process.execPath, ["-e", ""]);
    child.on("exit", () => done(child.pid));
  });

// A main checkout with one locked worktree `wt`, and a Claude home with an empty sessions folder.
const setup = (reason) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-unlock-")));
  const main = join(dir, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "a.txt"), "a\n");
  git(main, "add", "a.txt");
  git(main, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  const wt = join(dir, "wt");
  assert.equal(git(main, "worktree", "add", "-q", wt, "-b", "wt").status, 0);
  if (reason) assert.equal(git(main, "worktree", "lock", "--reason", reason, wt).status, 0);
  const home = join(dir, "claude");
  mkdirSync(join(home, "sessions"), { recursive: true });
  return { dir, main, wt, home };
};

const run = ({ main, wt, home }, path = wt) => spawnSync(process.execPath, [script, path], { cwd: main, encoding: "utf8", env: { ...process.env, SELO_CLAUDE_HOME: home } });
const removed = ({ main, wt }) => git(main, "worktree", "remove", wt).status === 0;
const session = ({ home }, name, data) => writeFileSync(join(home, name), JSON.stringify(data));

test("a stale Claude lock refuses the remove; lifted, the remove succeeds", async () => {
  const pid = await deadPid();
  const t = setup(`claude session x (pid ${pid})`);
  try {
    const before = git(t.main, "worktree", "remove", t.wt);
    assert.notEqual(before.status, 0);
    assert.match(before.stderr, /locked working tree/);
    const out = run(t);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /^unlocked: /);
    assert.ok(removed(t));
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("kept: a live session runs in the worktree or a subfolder, whatever the lock's pid", async () => {
  const pid = await deadPid();
  for (const cwd of [null, "sub"]) {
    const t = setup(`claude session x (pid ${pid})`);
    try {
      session(t, "sessions/1.json", { pid: process.pid, cwd: (cwd ? join(t.wt, cwd) : t.wt).replace(/\//g, "\\") });
      const out = run(t);
      assert.equal(out.status, 0, out.stderr);
      assert.match(out.stdout, /^kept: a live Claude session/);
      assert.ok(!removed(t));
    } finally {
      rmSync(t.dir, { recursive: true, force: true });
    }
  }
});

test("unlocked: a session file of the worktree whose pid ended, or of another folder", async () => {
  const pid = await deadPid();
  const t = setup(`claude session x (pid ${pid})`);
  try {
    session(t, "sessions/1.json", { pid, cwd: t.wt });
    session(t, "sessions/2.json", { pid: process.pid, cwd: t.main });
    assert.match(run(t).stdout, /^unlocked: /);
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("kept: the lock's pid is running", () => {
  const t = setup(`claude session x (pid ${process.pid})`);
  try {
    assert.match(run(t).stdout, /^kept: pid \d+ of the lock is running/);
    assert.ok(!removed(t));
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("kept: a lock that is not Claude Code's", async () => {
  const pid = await deadPid();
  const t = setup(`hand lock, claude session x (pid ${pid})`);
  try {
    assert.match(run(t).stdout, /^kept: lock not Claude Code's/);
    assert.ok(!removed(t));
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("no lock: nothing to do, exit 0", () => {
  const t = setup(null);
  try {
    const out = run(t);
    assert.equal(out.status, 0);
    assert.match(out.stdout, /^not locked: /);
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("kept: the sessions folder is missing", async () => {
  const pid = await deadPid();
  const t = setup(`claude session x (pid ${pid})`);
  try {
    rmSync(join(t.home, "sessions"), { recursive: true });
    assert.match(run(t).stdout, /^kept: .* unreadable/);
    assert.ok(!removed(t));
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("kept: a selo export entry rooted there is not ended; an ended one does not keep it", async () => {
  const pid = await deadPid();
  const t = setup(`claude session x (pid ${pid})`);
  try {
    mkdirSync(join(t.home, "selo", "sessions"), { recursive: true });
    session(t, "selo/sessions/a.json", { sessionId: "a", root: t.wt.replace(/\\/g, "/"), status: "running" });
    assert.match(run(t).stdout, /^kept: selo session a is running/);
    session(t, "selo/sessions/a.json", { sessionId: "a", root: t.wt.replace(/\\/g, "/"), status: "ended" });
    assert.match(run(t).stdout, /^unlocked: /);
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});

test("bad arguments and a path that is no worktree fail", () => {
  const t = setup(null);
  try {
    assert.equal(spawnSync(process.execPath, [script], { cwd: t.main }).status, 2);
    const out = run(t, t.home);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /not a worktree/);
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
});
