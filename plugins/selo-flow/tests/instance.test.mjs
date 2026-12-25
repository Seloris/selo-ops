import "./long-temp.mjs";
// The one instance of a project with fixed ports (scripts/instance.mjs, docs/runs.md): its turns, its places, its loans.
// Temporary repositories, small servers on free ports, a temporary Claude home, Selo Ops always a stub.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { killTree, portFree } from "../scripts/run.mjs";
import { isAlive, normRoot } from "../scripts/slots.mjs";
import { project, runScript, slotFile, start, waitFree } from "./fixtures/run-project.mjs";

const script = (name) => (isAbsolute(name) ? name : join(dirname(runScript), name));
const opt = { timeout: 120000 };
const pids = [];
const dirs = [];
const stubs = [];
after(() => {
  for (const s of stubs) s.close();
  for (const pid of pids) killTree(pid);
  for (const dir of dirs) {
    // Those the plugin started again by itself.
    if (existsSync(join(dir, ".git", "selo", "slots", "0.json"))) for (const c of slotFile(dir, 0).components) [c.pid, c.supervisor].forEach(killTree);
  }
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

// Selo Ops: `resumable` says which sessions it can resume; `old`: one from before the queue.
const ops = async ({ resumable = () => true, old = false, port = 0 } = {}) => {
  const asked = [];
  const server = createHttp((req, res) => {
    const url = new URL(req.url, "http://x");
    asked.push(url.searchParams.get("session"));
    if (old) return res.writeHead(404).end("{}");
    res.end(JSON.stringify({ canResume: resumable(url.searchParams.get("session")) }));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  stubs.push(server);
  return { asked, url: `http://127.0.0.1:${server.address().port}` };
};
const deadPort = async () => {
  const { url } = await ops();
  await new Promise((r) => stubs.pop().close(r));
  return url;
};

// A project (main checkout, worktrees `a`, `b`, `c`), each command run as a session, Selo Ops or a terminal.
const make = async ({ fixed = true, opsUrl } = {}) => {
  const { dir, base } = await project();
  writeFileSync(join(dir, "selo.yaml"), `name: r\n${fixed ? "fixed_ports: true\n" : ""}components:\n  - {name: srv, path: srv, port: ${base}}\n`);
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  git("checkout", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  const wt = Object.fromEntries(["a", "b", "c"].map((n) => {
    const path = `${dir}-${n}`;
    git("worktree", "add", "-q", path, "-b", n);
    dirs.push(path);
    return [n, path];
  }));
  dirs.push(dir);
  const home = mkdtempSync(join(tmpdir(), "selo-claude-"));
  dirs.push(home);
  mkdirSync(join(home, "sessions"));
  const live = (sessionId, pid = process.pid) => writeFileSync(join(home, "sessions", `${sessionId}.json`), JSON.stringify({ sessionId, pid }));
  for (const s of ["A", "B", "C"]) live(s);
  const env = (who) => {
    const e = { ...process.env, SELO_CLAUDE_HOME: home, SELO_OPS_URL: opsUrl, SELO_OPS_RETRY_MS: "300", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
    delete e.SELO_STARTED_BY;
    delete e.CLAUDE_CODE_SESSION_ID;
    if (who === "ops") e.SELO_STARTED_BY = "selo-ops";
    else if (who) e.CLAUDE_CODE_SESSION_ID = who;
    return e;
  };
  // Never spawnSync: the stub of Selo Ops answers from this process.
  const exec = (file, who, cwd, args, extra = {}) =>
    new Promise((done) => {
      const p = spawn(process.execPath, [script(file), ...args], { cwd, env: { ...env(who), ...extra } });
      let [stdout, stderr] = ["", ""];
      p.stdout.on("data", (d) => (stdout += d));
      p.stderr.on("data", (d) => (stderr += d));
      p.once("exit", (code) => done({ code, stdout, stderr }));
    });
  const inst = async (who, cwd, ...args) => {
    const r = await exec("instance.mjs", who, cwd, args);
    return { code: r.code, stderr: r.stderr, ...(r.stdout.trim() && JSON.parse(r.stdout)) };
  };
  const serve = async (who, cwd) => {
    const s = await start(cwd, runScript, env(who));
    pids.push(s.child.pid);
    return s;
  };
  const recordFile = join(dir, ".git", "selo", "instance.json");
  return {
    dir, base, wt, git, live, env, exec, inst, serve, recordFile,
    status: () => inst(null, dir, "status"),
    record: () => JSON.parse(readFileSync(recordFile, "utf8")),
    stop: (who, cwd) => exec("run.mjs", who, cwd, ["--stop"]),
    // The branch `n` registered, then tested in the main checkout.
    register: async (n) => {
      writeFileSync(join(wt[n], "f.txt"), n);
      execFileSync("git", ["-C", wt[n], "add", "f.txt"]);
      execFileSync("git", ["-C", wt[n], "commit", "-q", "-m", `feat: ${n}`], { env: env(null) });
      const r = await exec("landing.mjs", null, dir, ["add", wt[n], "--base", "main"]);
      assert.equal(r.code, 0, r.stderr);
    },
    landing: async (...args) => {
      const r = await exec("landing.mjs", "ops", dir, args);
      assert.equal(r.code, 0, r.stderr);
      return JSON.parse(r.stdout);
    },
  };
};
const until = async (fn, what) => {
  for (let i = 0; i < 150; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`never: ${what}`);
};
const ranks = (s) => s.places.map((p) => p.sessionId ?? p.branch);

test("no fixed_ports: free, no file written, a run and its stop as before", opt, async () => {
  const p = await make({ fixed: false, opsUrl: "http://127.0.0.1:1" });
  assert.deepEqual([(await p.inst("A", p.wt.a, "claim")).action, (await p.inst("A", p.wt.a, "release")).code], ["free", 0]);
  await p.serve("A", p.wt.a);
  await p.serve("B", p.wt.b);
  assert.equal((await p.stop("A", p.wt.a)).code, 0);
  assert.equal((await p.stop("B", p.wt.b)).code, 0);
  await p.register("c");
  assert.equal("instance" in (await p.landing("test", "c")), false);
  assert.equal((await p.landing("untest", "c")).action, "untested");
  assert.equal(existsSync(p.recordFile), false);
});

test("three sessions in order: the turn kept before any server runs, one at a time, the same one twice", opt, async () => {
  const { url, asked } = await ops();
  const p = await make({ opsUrl: url });
  const a = await p.inst("A", p.wt.a, "claim");
  assert.deepEqual([a.code, a.action, a.turn.root], [0, "given", normRoot(p.wt.a)]);
  assert.deepEqual(asked, [], "a free instance asks nobody");
  assert.equal((await p.inst("A", p.wt.a, "claim")).turn.since, a.turn.since);

  const b = await p.inst("B", p.wt.b, "claim");
  assert.deepEqual([b.code, b.action, b.rank, b.holder.kind, b.holder.sessionId], [3, "waiting", 1, "session", "A"]);
  const c = await p.inst("C", p.wt.c, "claim");
  assert.equal(c.rank, 2);
  assert.equal((await p.inst("B", p.wt.b, "claim")).rank, 1, "asked twice, one place");
  assert.deepEqual(ranks(await p.status()), ["B", "C"]);

  // Nobody else starts, no server running yet: a session, Selo Ops, a terminal.
  for (const who of ["B", "ops", null]) {
    const r = await p.exec("run.mjs", who, p.wt.b, []);
    assert.equal(r.code, 3, r.stdout + r.stderr);
    assert.match(r.stdout, /browser test of the session A/);
  }
  await p.serve("A", p.wt.a);
  assert.equal((await p.inst("ops", p.dir, "give", "B")).action, "held");
  assert.equal((await p.stop("A", p.wt.a)).code, 0);
  let s = await p.status();
  assert.deepEqual([s.turn, s.holder?.kind ?? null], [null, null], "its own stop gives the turn back");

  // Free, but B waits first: C and a newcomer stay behind it.
  assert.deepEqual([(await p.inst("C", p.wt.c, "claim")).rank, (await p.inst("A", p.wt.a, "claim")).rank], [2, 3]);
  assert.equal((await p.inst("ops", p.dir, "give", "B")).action, "given");
  assert.equal((await p.inst("ops", p.dir, "give", "C")).code, 3);
  assert.equal((await p.inst("B", p.wt.b, "claim")).action, "given", "resumed, it finds its turn");

  // Nobody took it: back at its rank. Then it leaves, and the next is given.
  assert.equal((await p.inst("ops", p.dir, "pass", "B")).action, "passed");
  assert.deepEqual(ranks(await p.status()), ["B", "C", "A"]);
  assert.equal((await p.inst("ops", p.dir, "release", "B")).action, "left");
  assert.equal((await p.inst("ops", p.dir, "give", "B")).code, 6);
  assert.equal((await p.inst("ops", p.dir, "give", "C")).action, "given");
  s = await p.status();
  assert.deepEqual([s.turn.sessionId, ranks(s)], ["C", ["A"]]);
});

test("two asking at once: one turn, one place", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  const both = await Promise.all([p.inst("A", p.wt.a, "claim"), p.inst("B", p.wt.b, "claim")]);
  assert.deepEqual(both.map((r) => r.action).sort(), ["given", "waiting"]);
  assert.equal((await p.status()).places.length, 1);
});

test("a failed start gives the turn back; a stop from elsewhere does not", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.inst("A", p.wt.a, "claim");
  await p.serve("A", p.wt.a);
  assert.equal((await p.stop(null, p.wt.a)).code, 0);
  assert.equal((await p.status()).turn.sessionId, "A", "the person's stop leaves the turn to its session");
  await waitFree(p.base);
  writeFileSync(join(p.wt.a, "srv", "server.mjs"), "process.exit(4);\n");
  assert.equal((await p.exec("run.mjs", "A", p.wt.a, [])).code, 1);
  assert.equal((await p.status()).turn, null);

  // The port taken before anything is spawned.
  await p.inst("A", p.wt.a, "claim");
  const squatter = createHttp().listen(p.base);
  try {
    assert.equal((await p.exec("run.mjs", "A", p.wt.a, [])).code, 1);
    assert.equal(p.record().turn, null);
  } finally {
    await new Promise((r) => squatter.close(r));
  }
});

test("held by an app, from another checkout or outside selo; its own checkout's is no obstacle", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.serve(null, p.wt.a);
  const b = await p.inst("B", p.wt.b, "claim");
  assert.deepEqual([b.code, b.holder.kind, b.holder.branch, b.holder.root, b.holder.startedBy.kind], [3, "app", "a", normRoot(p.wt.a), "terminal"]);
  assert.equal((await p.inst("ops", p.dir, "give", "B")).code, 3);
  assert.equal((await p.inst("A", p.wt.a, "claim")).action, "given", "on what its checkout runs, before the queue");
  assert.equal((await p.inst("C", p.wt.a, "claim")).action, "waiting", "another session tests there");
  assert.equal((await p.inst("A", p.wt.a, "release")).action, "released");
  assert.equal(await portFree(p.base), false, "a server its test did not start still runs");
  await p.stop(null, p.wt.a);
  await waitFree(p.base);

  const outside = createHttp().listen(p.base);
  try {
    assert.deepEqual((await p.inst("C", p.wt.c, "claim")).holder, { kind: "foreign", ports: [p.base], since: null });
  } finally {
    await new Promise((r) => outside.close(r));
  }
});

test("a dead session: with Selo Ops its turn is Selo Ops' to end; without, the next one ends it, its servers stopped", opt, async () => {
  const there = await ops();
  const p = await make({ opsUrl: there.url });
  await p.inst("A", p.wt.a, "claim");
  const { child } = await p.serve("A", p.wt.a);
  p.live("A", 2 ** 30); // no such process
  assert.equal((await p.inst("B", p.wt.b, "claim")).action, "waiting");
  const away = await deadPort();
  const b = await p.exec("instance.mjs", "B", p.wt.b, ["claim"], { SELO_OPS_URL: away });
  assert.equal(JSON.parse(b.stdout).action, "given", b.stdout);
  assert.ok(await waitFree(p.base));
  await until(() => !isAlive(child.pid), "its run gone");

  // Ended by Selo Ops: the servers its test started go too.
  await p.serve("B", p.wt.b);
  assert.equal((await p.inst("ops", p.dir, "release", "B")).action, "released");
  assert.ok(await waitFree(p.base));
});

test("Selo Ops absent, too old, or unable to resume the session: no place, the person asked; back within the wait: a place", opt, async () => {
  const old = await ops({ old: true });
  const cannot = await ops({ resumable: () => false });
  const away = await deadPort();
  const p = await make({ opsUrl: away });
  await p.inst("A", p.wt.a, "claim");
  const claimWith = async (url, extra = {}) => JSON.parse((await p.exec("instance.mjs", "B", p.wt.b, ["claim"], { SELO_OPS_URL: url, ...extra })).stdout);
  for (const url of [away, old.url, cannot.url]) assert.deepEqual([(await claimWith(url)).action, (await p.status()).places], ["held", []], url);

  const late = claimWith(away, { SELO_OPS_RETRY_MS: "20000" });
  await new Promise((r) => setTimeout(r, 1500));
  await ops({ port: Number(new URL(away).port) });
  assert.equal((await late).action, "waiting");

  // The queue of a Selo Ops that is gone: ignored once the instance is free.
  await p.inst("A", p.wt.a, "release");
  const gone = await deadPort();
  const c = await p.exec("instance.mjs", "C", p.wt.c, ["claim"], { SELO_OPS_URL: gone });
  assert.equal(JSON.parse(c.stdout).action, "given");
});

test("the agreement: Selo Ops' alone, never a session's; behind a browser test, the next one", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.inst("A", p.wt.a, "claim");
  await p.inst("B", p.wt.b, "claim");
  await p.inst("C", p.wt.c, "claim");
  for (const args of [["lend", "C"], ["give", "C"], ["pass", "A"], ["returned"], ["release", "A"], ["lend", "--agreed"]]) {
    const r = await p.inst("C", p.wt.c, ...args);
    assert.deepEqual([r.code, r.action], [1, "refused"], args.join(" "));
  }
  const disguised = await p.exec("instance.mjs", "C", p.wt.c, ["lend", "C"], { SELO_STARTED_BY: "selo-ops" });
  assert.equal(disguised.code, 1);
  assert.equal((await p.inst(null, p.dir, "lend", "C")).code, 1, "a terminal is not Selo Ops");
  assert.equal((await p.inst("ops", p.dir, "lend", "Z")).code, 6);
  assert.equal((await p.inst("ops", p.dir, "lend")).code, 2);

  const next = await p.inst("ops", p.dir, "lend", "C");
  assert.deepEqual([next.code, next.action, next.holder.sessionId], [0, "next", "A"]);
  const s = await p.status();
  assert.deepEqual([s.turn.sessionId, ranks(s)], ["A", ["C", "B"]]);
});

test("a branch under test: holds without its app, lent on the click, given back before the others", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.register("c");
  assert.deepEqual((await p.landing("test", "c")).instance, { action: "holds" });
  const main = normRoot(p.dir);
  const b = await p.inst("B", p.wt.b, "claim");
  assert.deepEqual([b.action, b.holder.kind, b.holder.branch, b.holder.worktree, b.holder.root, !!b.holder.since], ["waiting", "branch", "c", basename(p.wt.c), main, true]);
  assert.match((await p.exec("run.mjs", null, p.wt.b, [])).stdout, /the branch c under test/);
  assert.deepEqual((await p.landing("test", "c")).instance, { action: "holds" }, "tested again, still its turn, whoever waits");

  await p.serve("ops", p.dir);
  const stop = await p.stop("B", p.dir);
  assert.equal(stop.code, 3, stop.stdout);
  assert.equal(await portFree(p.base), false);

  const lent = await p.inst("ops", p.dir, "lend", "B");
  assert.deepEqual([lent.action, lent.loan.from.kind, lent.loan.from.branch, lent.loan.by, lent.loan.servers], ["given", "branch", "c", "selo-ops", [{ name: "srv", mode: "dev" }]], JSON.stringify(lent));
  assert.ok(await portFree(p.base));
  assert.equal((await p.exec("run.mjs", "ops", p.dir, [])).code, 3, "not started again while lent");
  assert.equal((await p.inst("A", p.dir, "claim")).action, "waiting", "a correction waits while it is lent");
  await p.serve("B", p.wt.b);
  await p.stop("B", p.wt.b);
  await waitFree(p.base);
  let s = await p.status();
  assert.deepEqual([s.turn, s.holder.kind, s.holder.isReturning, !!s.loan.returningSince], [null, "branch", true, true]);
  assert.equal((await p.inst("ops", p.dir, "give", "A")).code, 3, "given back before any place");
  await p.serve("ops", p.dir);
  s = await p.status();
  assert.deepEqual([s.loan, s.holder.kind], [null, "branch"]);

  // Its correction: in the main checkout, under the branch's own turn; the app of the test stays.
  assert.equal((await p.inst("A", p.dir, "claim")).action, "given");
  assert.equal((await p.inst("A", p.dir, "release")).action, "released");
  assert.equal(await portFree(p.base), false);

  await p.stop("ops", p.dir);
  await waitFree(p.base);
  // Lent with no app running: nothing to give back.
  await p.inst("B", p.wt.b, "claim");
  assert.deepEqual((await p.inst("ops", p.dir, "lend", "B")).loan.servers, []);
  await p.inst("B", p.wt.b, "release");
  assert.deepEqual([(await p.status()).loan, (await p.status()).holder.kind], [null, "branch"]);
  await p.landing("untest", "c");
  assert.deepEqual([(await p.status()).holder, p.record().tested], [null, null]);
});

test("the person's yes in the session: refused while Selo Ops can resume it, nothing stopped; taken when it cannot", opt, async () => {
  let canResume = true;
  const { url } = await ops({ resumable: () => canResume });
  const p = await make({ opsUrl: url });
  await p.register("c");
  await p.landing("test", "c");
  await p.serve("ops", p.dir);
  // Before any claim, then from its place.
  for (const step of ["no place", "waiting"]) {
    const r = await p.inst("B", p.wt.b, "lend", "--agreed");
    assert.deepEqual([r.code, r.action], [1, "refused"], step);
    assert.match(r.reason, /Selo Ops can resume this session/, step);
    const s = await p.status();
    assert.deepEqual([s.turn, s.loan, s.holder.kind, await portFree(p.base)], [null, null, "branch", false], step);
    if (step === "no place") assert.equal((await p.inst("B", p.wt.b, "claim")).action, "waiting");
  }
  canResume = false;
  const lent = await p.inst("B", p.wt.b, "lend", "--agreed");
  assert.deepEqual([lent.action, lent.loan?.by, ranks(await p.status())], ["given", "session", []]);
  // Nothing to start again once the branch leaves its test.
  await p.landing("untest", "c");
  await p.inst("B", p.wt.b, "release");
});

test("« Tester » behind a browser test: a place, its turn, left by `untest` or a branch switched by hand", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.register("c");
  await p.inst("A", p.wt.a, "claim");
  assert.deepEqual((await p.landing("test", "c")).instance, { action: "waiting", rank: 1 });
  assert.equal((await p.inst("B", p.wt.b, "claim")).rank, 2);
  assert.equal((await p.exec("run.mjs", "ops", p.dir, [])).code, 3);
  assert.equal((await p.inst("ops", p.dir, "give", "--branch", "c")).code, 3);
  await p.inst("A", p.wt.a, "release");
  assert.equal((await p.status()).holder, null, "waiting, it holds nothing");
  assert.equal((await p.inst("ops", p.dir, "give", "--branch", "c")).action, "given");
  const s = await p.status();
  assert.deepEqual([s.holder.kind, ranks(s)], ["branch", ["B"]]);

  p.git("checkout", "-q", "main");
  assert.equal((await p.status()).holder, null, "left by hand");
  p.git("checkout", "-q", "c");
  await p.landing("untest", "c");
  assert.deepEqual((await p.landing("test", "c")).instance, { action: "waiting", rank: 2 });
  await p.landing("untest", "c");
  assert.deepEqual(ranks(await p.status()), ["B"]);

  // Under test since before the queue, no record: it holds the instance. Gone while lent: nothing to give back.
  p.git("checkout", "-q", "c");
  const held = await p.status();
  assert.deepEqual([held.holder.kind, held.holder.since], ["branch", null]);
  await p.serve(null, p.dir);
  assert.equal((await p.inst("ops", p.dir, "lend", "B")).action, "given");
  p.git("checkout", "-q", "main");
  await p.inst("B", p.wt.b, "release");
  assert.deepEqual([(await p.status()).loan, (await p.status()).holder], [null, null]);
});

test("a program outside selo: named and left running, unless confirmed; a refused stop gives nothing", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  const outside = spawn(process.execPath, ["-e", `require("node:http").createServer((q, s) => s.end("x")).listen(${p.base})`], { stdio: "ignore", detached: process.platform !== "win32" });
  pids.push(outside.pid);
  await until(async () => !(await portFree(p.base)), "the program answers");
  await p.inst("B", p.wt.b, "claim");
  const foreign = (pid) => JSON.stringify([{ name: "srv", root: normRoot(p.wt.a), port: p.base, pid }]);
  const r = await p.inst("ops", p.dir, "lend", "B");
  assert.deepEqual([r.code, r.action, r.ports, isAlive(outside.pid)], [4, "foreign", [p.base], true]);
  assert.equal((await p.inst("ops", p.dir, "lend", "B", "--foreign", JSON.stringify([{ name: "x", root: p.wt.a, port: 1, pid: 1 }]))).code, 4, "another port named");
  assert.deepEqual([(await p.status()).turn, ranks(await p.status())], [null, ["B"]]);

  assert.equal((await p.inst("ops", p.dir, "lend", "B", "--foreign", foreign(2 ** 30))).action, "refused", "its pid changed since");
  assert.equal(isAlive(outside.pid), true);
  // Its pid alive, another program's since: it holds the port no more.
  const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: process.platform !== "win32" });
  pids.push(other.pid);
  const moved = await p.inst("ops", p.dir, "lend", "B", "--foreign", foreign(other.pid));
  assert.deepEqual([moved.action, (await p.status()).loan, isAlive(other.pid), isAlive(outside.pid)], ["refused", null, true, true]);
  assert.match(moved.reason, /no longer holds port/);

  const given = await p.inst("ops", p.dir, "lend", "B", "--foreign", foreign(outside.pid));
  assert.deepEqual([given.action, given.loan.from.kind, given.loan.from.root, given.loan.servers], ["given", "foreign", normRoot(p.wt.a), [{ name: "srv", mode: "dev" }]]);
  assert.ok(await portFree(p.base));
  await p.inst("B", p.wt.b, "release");
  assert.equal((await p.exec("run.mjs", null, p.wt.c, [])).code, 3, "the lender first");
  assert.equal((await p.inst("ops", p.dir, "returned")).action, "returned");
  assert.equal((await p.status()).holder, null);

  // The system refuses the kill: no turn, the place kept, the app still recorded.
  await p.serve(null, p.wt.a);
  await p.inst("B", p.wt.b, "claim");
  const refusing = join(p.dir, "refusing.mjs");
  writeFileSync(refusing, `import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const [exec, kill] = [cp.execFileSync, process.kill];
const refuse = () => { throw Object.assign(new Error("EPERM"), { code: "EPERM" }); };
cp.execFileSync = (file, ...a) => (file === "taskkill" ? refuse() : exec(file, ...a));
process.kill = (pid, signal) => (signal === 0 ? kill.call(process, pid, 0) : refuse());
syncBuiltinESMExports();
const { main } = await import(${JSON.stringify(pathToFileURL(script("instance.mjs")).href)});
process.exitCode = await main(["lend", "B"]);
`);
  const kept = await p.exec(refusing, "ops", p.dir, []);
  assert.deepEqual([kept.code, JSON.parse(kept.stdout).action], [1, "refused"], kept.stderr);
  const s = await p.status();
  assert.deepEqual([s.turn, s.loan, s.holder.kind, ranks(s)], [null, null, "app", ["B"]]);
  await p.stop(null, p.wt.a);
});

test("the app of another checkout beside a branch under test: it holds the instance, and it is what a loan starts again", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.register("c");
  await p.serve(null, p.wt.a);
  await p.landing("test", "c");
  const a = normRoot(p.wt.a);
  const fix = await p.inst("C", p.dir, "claim");
  assert.deepEqual([fix.action, fix.holder.kind, fix.holder.root], ["waiting", "app", a], "the branch's correction cannot start beside it");
  const held = await p.exec("run.mjs", null, p.dir, []);
  assert.deepEqual([held.code, held.stdout.includes(a)], [3, true], held.stdout + held.stderr);

  await p.inst("B", p.wt.b, "claim");
  const lent = await p.inst("ops", p.dir, "lend", "B");
  assert.deepEqual([lent.action, lent.loan.from.kind, lent.loan.from.root, lent.loan.servers], ["given", "app", a, [{ name: "srv", mode: "dev" }]]);
  await p.inst("B", p.wt.b, "release");
  assert.equal((await p.exec("run.mjs", "ops", p.dir, [])).code, 3, "given back to its checkout, not to the branch's");
  await p.serve("ops", p.wt.a);
  assert.deepEqual([(await p.status()).loan, (await p.status()).holder.root], [null, a]);
  // A stop asked for the main checkout, from a page not read again since: another checkout's app stays.
  assert.equal((await p.stop("ops", p.dir)).code, 0);
  assert.equal(await portFree(p.base), false);
  await p.stop(null, p.wt.a);
  await waitFree(p.base);
  assert.equal((await p.status()).holder.kind, "branch", "the branch's again once that app is stopped");
});

test("`untest` inside a session: refused while the branch's app runs and it did not start it, nothing moved", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  await p.register("c");
  await p.landing("test", "c");
  await p.serve("ops", p.dir);
  const refused = await p.exec("landing.mjs", "B", p.dir, ["untest", "c"]);
  assert.deepEqual([refused.code, JSON.parse(refused.stdout).action], [1, "refused"], refused.stdout + refused.stderr);
  assert.match(JSON.parse(refused.stdout).reason, /srv runs for the branch under test/);
  assert.equal(p.git("branch", "--show-current").trim(), "c");
  assert.equal((await p.stop("B", p.dir)).code, 3, "its app is protected still");
  await p.stop("ops", p.dir);
  await waitFree(p.base);
  // Its own server, then none.
  await p.serve("B", p.dir);
  assert.equal((await p.exec("landing.mjs", "B", p.dir, ["untest", "c"])).code, 0);
  await p.stop("B", p.dir);
});

test("a recorded pid another process took since: never killed, by a turn's end nor a stop", opt, async () => {
  const { url } = await ops();
  const p = await make({ opsUrl: url });
  const stranger = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: process.platform !== "win32" });
  pids.push(stranger.pid);
  await p.inst("A", p.wt.a, "claim");
  await p.serve("A", p.wt.a);
  await p.exec("run.mjs", null, p.wt.a, ["--stop"]);
  await waitFree(p.base);
  // Its server recorded an hour ago, the pid the stranger's now.
  const hourAgo = new Date(Date.now() - 3600000).toISOString();
  const slot = join(p.dir, ".git", "selo", "slots", "0.json");
  const leave = () => writeFileSync(slot, JSON.stringify({ ...slotFile(p.dir, 0), stoppedAt: null, exited: [], components: [{ name: "srv", mode: "dev", url: `http://localhost:${p.base}`, pid: stranger.pid, supervisor: 2 ** 30, startedAt: hourAgo, readyAt: hourAgo, startedBy: { kind: "session", sessionId: "A" } }] }));
  leave();
  writeFileSync(p.recordFile, JSON.stringify({ ...p.record(), turn: { ...p.record().turn, since: new Date(Date.now() - 7200000).toISOString() } }));
  assert.equal((await p.inst("ops", p.dir, "release", "A")).action, "released");
  assert.deepEqual([isAlive(stranger.pid), slotFile(p.dir, 0).components], [true, []]);
  leave();
  assert.equal((await p.stop(null, p.wt.a)).code, 0);
  assert.deepEqual([isAlive(stranger.pid), slotFile(p.dir, 0).components], [true, []]);
});

test("without Selo Ops, the person's yes in the session: the app stopped, then started again by the plugin", opt, async () => {
  const p = await make({ opsUrl: await deadPort() });
  await p.register("c");
  await p.landing("test", "c");
  await p.serve(null, p.dir);
  assert.equal((await p.inst("B", p.wt.b, "claim")).action, "held");
  const lent = await p.inst("B", p.wt.b, "lend", "--agreed");
  assert.deepEqual([lent.action, lent.loan.by], ["given", "session"], JSON.stringify(lent));
  assert.equal((await p.inst("A", p.wt.a, "lend", "--agreed")).action, "held", "a browser test is never cut");
  await p.serve("B", p.wt.b);
  await p.stop("B", p.wt.b);
  await until(() => {
    try {
      const run = slotFile(p.dir, 0);
      return run.root === normRoot(p.dir) && run.components[0]?.readyAt;
    } catch {
      return false; // being written
    }
  }, "the branch's app started again");
  const s = await p.status();
  assert.deepEqual([s.loan, s.turn, s.holder.kind], [null, null, "branch"]);
  await p.stop(null, p.dir);
});
