// The registry of runs (docs/runs.md): who started what, its times, exits and logs, the services, the fixed
// ports. Fake processes and temporary git repositories only; every pid killed here was started by the test.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { killTree, LOG_MAX, portFree, startedBy } from "../scripts/run.mjs";
import { bootTime, isAlive, normRoot, withLock } from "../scripts/slots.mjs";
import { freeBase, project, runScript, slotFile, start, stopRun, waitFree } from "./fixtures/run-project.mjs";

const until = async (fn, what) => {
  for (let i = 0; i < 100; i++) {
    const v = await fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`never: ${what}`);
};
const serviceFile = (dir) => {
  try {
    return JSON.parse(readFileSync(join(dir, ".git", "selo", "services", "store.json"), "utf8"));
  } catch {
    return null;
  }
};
const SERVER = 'import { createServer } from "node:http";\ncreateServer((q, s) => s.end("x")).listen(Number(process.env.PORT));\n';

const pids = [];
const dirs = [];
const track = ({ child, run }) => (pids.push(child.pid), { child, run });
after(() => {
  for (const pid of pids) killTree(pid);
  for (const dir of dirs) {
    const svc = serviceFile(dir);
    if (svc && svc.exitedAt == null) killTree(svc.pid);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

// The fixture's project with `srv` and `web` (its own server), `yaml` added at the top, `needs` on srv.
const make = async ({ yaml = "", needs = "[]", server } = {}) => {
  const { dir, base } = await project();
  dirs.push(dir);
  const web = await freeBase();
  writeFileSync(join(dir, "selo.yaml"), `name: r\n${yaml}components:\n  - {name: srv, path: srv, port: ${base}, needs: ${needs}}\n  - {name: web, path: web, port: ${web}}\n`);
  mkdirSync(join(dir, "web"));
  writeFileSync(join(dir, "web", "CLAUDE.md"), "```component\nkind: api\ncommands:\n  build: b\n  serve: node server.mjs\n```\n");
  writeFileSync(join(dir, "web", "server.mjs"), SERVER);
  if (server) writeFileSync(join(dir, "srv", "server.mjs"), server);
  return { dir, base, web };
};
const withService = async (script = 'require("node:net").createServer().listen(PORT, () => console.log("store up"))') => {
  const port = await freeBase();
  const made = await make({ yaml: `services:\n  - name: store\n    port: ${port}\n    start: node store.cjs\n`, needs: "[store]" });
  writeFileSync(join(made.dir, "store.cjs"), script.replace("PORT", port));
  return { ...made, port };
};
// A second checkout of the project: a real worktree.
const worktree = (dir) => {
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir, stdio: "ignore" });
  git("add", "-A");
  git("commit", "-q", "-m", "x");
  const other = `${dir}-wt`;
  git("worktree", "add", "-q", other, "-b", "wt");
  dirs.unshift(other);
  return other;
};

test("startedBy: selo-ops wins, else the session, else a terminal", () => {
  assert.deepEqual(startedBy({ SELO_STARTED_BY: "selo-ops", CLAUDE_CODE_SESSION_ID: "s" }), { kind: "selo-ops" });
  assert.deepEqual(startedBy({ CLAUDE_CODE_SESSION_ID: "s" }), { kind: "session", sessionId: "s" });
  assert.deepEqual(startedBy({}), { kind: "terminal" });
});

test("a component's entry: who, when, its supervisor, its log; a crash leaves its code in `exited` until it restarts", { timeout: 60000 }, async () => {
  const { dir, web } = await make({ server: SERVER.replace('s.end("x")', '(console.error("boom"), process.exit(7))').replace(/^/, "let n = 0;\n").replace("(q, s) =>", "(q, s) => n++ < 1 ? s.end() :") });
  const { child, run } = track(await start(dir, runScript, { ...process.env, CLAUDE_CODE_SESSION_ID: "abc" }));
  const rec = slotFile(dir, 0);
  assert.equal(rec.v, 2);
  const srv = rec.components.find((c) => c.name === "srv");
  assert.deepEqual(srv.startedBy, { kind: "session", sessionId: "abc" });
  assert.equal(srv.supervisor, child.pid);
  assert.ok(srv.startedAt <= srv.readyAt && rec.startedAt <= srv.startedAt);
  assert.match(srv.log, /^([A-Z]:)?\/.*\/\.git\/selo\/logs\/0\/srv\.dev\.log$/);

  await fetch(run.components[0].url).catch(() => {});
  const gone = await until(() => slotFile(dir, 0).exited[0], "the crash recorded");
  assert.deepEqual([gone.name, gone.mode, gone.exitCode, gone.asked, gone.log, gone.startedBy, gone.startedAt], ["srv", "dev", 7, false, srv.log, srv.startedBy, srv.startedAt]);
  assert.ok(gone.exitedAt >= gone.startedAt);
  assert.deepEqual(slotFile(dir, 0).components.map((c) => c.name), ["web"], "out of `components`, as an older reader expects");
  assert.match(readFileSync(srv.log, "utf8"), /boom/, "its last words are in the log");

  // The other component stopped: srv's exit stays; srv started again, its entry goes and its log starts afresh.
  stopRun(dir);
  assert.ok(await waitFree(web));
  let exits = slotFile(dir, 0).exited;
  assert.deepEqual(exits.map((e) => [e.name, e.asked, e.exitCode]), [["srv", false, 7], ["web", true, "signal"]]);
  const again = track(await start(dir, runScript, process.env, ["srv"]));
  exits = slotFile(dir, again.run.slot).exited;
  assert.deepEqual(exits.map((e) => e.name), ["web"]);
  assert.match(readFileSync(`${srv.log}.1`, "utf8"), /boom/);
  assert.doesNotMatch(readFileSync(srv.log, "utf8"), /boom/);
  stopRun(dir);
});

test("a component that exits before answering: exit 1, its code in `exited`; Ctrl+C: asked", { timeout: 60000 }, async () => {
  const { dir } = await make({ server: "console.log('no way'); process.exitCode = 4;\n" });
  const r = spawnSync(process.execPath, [runScript, "srv", "--timeout", "20"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /srv exited \(4\) before answering/);
  const rec = slotFile(dir, 0);
  assert.deepEqual(rec.exited.map((e) => [e.name, e.exitCode, e.asked]), [["srv", 4, false]]);
  assert.ok(rec.stoppedAt);

  // A signal cannot be sent to a node process on Windows: the run gets it from inside.
  const script = join(dir, "interrupted.mjs");
  writeFileSync(script, `import { main } from ${JSON.stringify(pathToFileURL(runScript).href)};\nawait main(["web"], { out: (l) => l.startsWith("SELO_RUN") && process.emit("SIGINT") });\n`);
  const i = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  assert.equal(i.status, 0, i.stderr);
  const web = slotFile(dir, 0).exited.find((e) => e.name === "web");
  assert.deepEqual([web.asked, web.exitCode], [true, "signal"]);
});

test("a log is capped: one full rotation, never more", { timeout: 60000 }, async () => {
  const { dir } = await make({ server: `${SERVER}const l = "y".repeat(99999); for (let i = 0; i < 50; i++) console.log(i + l); console.log("last line");\n` });
  track(await start(dir, runScript, process.env, ["srv"]));
  const { log } = slotFile(dir, 0).components[0];
  await until(() => readFileSync(log, "utf8").includes("last line"), "the end of the output");
  assert.ok(statSync(log).size <= LOG_MAX);
  assert.ok(statSync(`${log}.1`).size <= LOG_MAX && statSync(`${log}.1`).size > LOG_MAX / 2);
  stopRun(dir);
});

test("a run killed with its components: their exit is recorded by the next one, an older record is read", { timeout: 60000 }, async () => {
  const { dir, base } = await make();
  const { child } = track(await start(dir, runScript, process.env, ["srv"]));
  const { components } = slotFile(dir, 0);
  killTree(child.pid);
  for (const c of components) killTree(c.pid);
  assert.ok(await waitFree(base));
  track(await start(dir, runScript, process.env, ["web"]));
  assert.deepEqual(slotFile(dir, 0).exited.map((e) => [e.name, e.exitCode, e.asked]), [["srv", "signal", false]]);
  stopRun(dir);

  // A record of 3.12.0, live: reused, its component left running, then stopped by an explicit --stop.
  const old = spawn(process.execPath, ["server.mjs"], { cwd: join(dir, "srv"), env: { ...process.env, PORT: String(base) }, stdio: "ignore", detached: process.platform !== "win32" });
  pids.push(old.pid);
  await until(async () => !(await portFree(base)), "the old server");
  writeFileSync(join(dir, ".git", "selo", "slots", "0.json"), JSON.stringify({ slot: 0, root: normRoot(dir), pid: old.pid, boot: bootTime(), startedAt: "t", stoppedAt: null, components: [{ name: "srv", mode: "dev", url: `http://localhost:${base}`, pid: old.pid }] }));
  assert.match(execFileSync(process.execPath, [runScript, "srv"], { cwd: dir, encoding: "utf8" }), /"started":false/);
  assert.match(stopRun(dir), /stopped srv \(dev\)/);
  assert.equal(slotFile(dir, 0).exited[0].asked, true);
});

test("a component Selo Ops recorded is reused, and survives the end of another run", { timeout: 60000 }, async () => {
  const { dir, base, web } = await make();
  const ops = spawn(process.execPath, ["server.mjs"], { cwd: join(dir, "srv"), env: { ...process.env, PORT: String(base) }, stdio: "ignore", detached: process.platform !== "win32" });
  pids.push(ops.pid);
  await until(async () => !(await portFree(base)), "its server");
  const entry = { name: "srv", mode: "dev", url: `http://localhost:${base}`, pid: ops.pid, startedAt: "t", readyAt: "t", supervisor: process.pid, startedBy: { kind: "selo-ops" }, log: "l", keep: true };
  mkdirSync(join(dir, ".git", "selo", "slots"), { recursive: true });
  writeFileSync(join(dir, ".git", "selo", "slots", "0.json"), JSON.stringify({ v: 2, slot: 0, root: normRoot(dir), pid: process.pid, boot: bootTime(), startedAt: "t", stoppedAt: null, components: [entry], exited: [] }));
  const { child, run } = track(await start(dir));
  assert.deepEqual(run.components.map((c) => c.started), [false, true]);
  const exited = new Promise((r) => child.once("exit", r));
  stopRun(dir, ["web"]);
  await exited;
  assert.ok(await waitFree(web));
  assert.ok(isAlive(ops.pid));
  assert.deepEqual(slotFile(dir, 0).components, [entry], "its entry as written, fields selo does not know included");
  assert.equal(slotFile(dir, 0).stoppedAt, null);
});

test("a service: started once for two slots, outlives the run killed with its tree, stopped only when named", { timeout: 90000 }, async () => {
  const { dir, port } = await withService();
  const other = worktree(dir);
  // Both at once, the second from the worktree.
  const [a, b] = (await Promise.all([start(other, runScript, process.env, ["srv"]), start(dir, runScript, process.env, ["srv"])])).map(track);
  assert.deepEqual([a, b].map((r) => r.run.services[0].started).sort(), [false, true]);
  assert.notEqual(a.run.slot, b.run.slot);
  const rec = await until(() => serviceFile(dir)?.readyAt && serviceFile(dir), "readyAt");
  assert.deepEqual([rec.v, rec.name, rec.port, rec.exitedAt], [2, "store", port, undefined]);
  assert.ok(rec.startedBy.kind && rec.boot && rec.startedAt);
  await until(() => readFileSync(rec.log, "utf8").includes("store up"), "its output in its log");

  stopRun(dir);
  for (const r of [a, b]) killTree(r.child.pid);
  assert.equal(await portFree(port), false, "alive after the runs are gone");
  const status = JSON.parse(execFileSync(process.execPath, [runScript, "--status"], { cwd: dir, encoding: "utf8" }));
  assert.deepEqual(status.services.map((s) => [s.name, s.live]), [["store", true]]);
  assert.ok(status.slots.length === 2 && status.slots.every((s) => typeof s.live === "boolean"));

  execFileSync("git", ["worktree", "remove", "--force", other], { cwd: dir, stdio: "pipe" });
  assert.equal(existsSync(other), false, "the service does not hold the worktree that started it");
  assert.match(stopRun(dir, ["store"]), /store: stopped/);
  assert.ok(await waitFree(port));
  assert.deepEqual([serviceFile(dir).asked, serviceFile(dir).exitCode], [true, "signal"]);
  assert.match(stopRun(dir, ["store"]), /store: not running/);
});

test("a service that crashes keeps its code; one that never answers fails the run; one alone needs no slot", { timeout: 60000 }, async () => {
  const { dir, port } = await withService('const s = require("node:net").createServer((c) => { c.on("data", () => { console.log("bye"); process.exit(3); }); c.on("error", () => {}); }).listen(PORT)');
  const only = execFileSync(process.execPath, [runScript, "store"], { cwd: dir, encoding: "utf8" });
  assert.deepEqual(JSON.parse(only.split("SELO_RUN ")[1]), { slot: null, mode: "dev", root: normRoot(dir), components: [], services: [{ name: "store", port, started: true }] });
  assert.equal(existsSync(join(dir, ".git", "selo", "slots")), false);
  await fetch(`http://localhost:${port}`).catch(() => {});
  const rec = await until(() => serviceFile(dir)?.exitedAt && serviceFile(dir), "its exit recorded with no run left");
  assert.deepEqual([rec.exitCode, rec.asked], [3, false]);
  assert.match(readFileSync(rec.log, "utf8"), /bye/);

  writeFileSync(join(dir, "store.cjs"), "process.exit(5)");
  const r = spawnSync(process.execPath, [runScript, "srv", "--timeout", "20"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /store exited \(5\) before answering/);
  assert.deepEqual([slotFile(dir, 0).components, slotFile(dir, 0).exited], [[], []], "srv was never spawned: no exit of it");
});

test("a service's record whose pid another process took since: not killed, not waited for", { timeout: 60000 }, async () => {
  const { dir, port } = await withService();
  const sleeper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e9)"], { stdio: "ignore" });
  pids.push(sleeper.pid);
  mkdirSync(join(dir, ".git", "selo", "services"), { recursive: true });
  writeFileSync(join(dir, ".git", "selo", "services", "store.json"), JSON.stringify({ v: 2, name: "store", port, pid: sleeper.pid, boot: bootTime(), startedAt: new Date(Date.now() - 60000).toISOString(), readyAt: null }));
  assert.match(stopRun(dir, ["store"]), /store: not running/);
  assert.match(execFileSync(process.execPath, [runScript, "store"], { cwd: dir, encoding: "utf8" }), /"started":true/);
  stopRun(dir, ["store"]);
  assert.ok(isAlive(sleeper.pid));
});

test("a service gone silent, its process alive: never started twice, still stopped by name", { timeout: 60000 }, async () => {
  const { dir, port } = await withService('const s = require("node:net").createServer((c) => { c.on("error", () => {}); c.on("data", () => { c.destroy(); s.close(); }); }).listen(PORT); setInterval(() => {}, 1e9)');
  execFileSync(process.execPath, [runScript, "store"], { cwd: dir });
  const { pid } = await until(() => serviceFile(dir)?.readyAt && serviceFile(dir), "readyAt");
  await fetch(`http://localhost:${port}`).catch(() => {});
  assert.ok(await waitFree(port));
  const r = spawnSync(process.execPath, [runScript, "store", "--timeout", "1"], { cwd: dir, encoding: "utf8" });
  assert.deepEqual([r.status, /did not answer/.test(r.stderr), serviceFile(dir).pid], [1, true, pid], r.stderr);
  assert.match(stopRun(dir, ["store"]), /store: stopped/);
  await until(() => !isAlive(pid), "its process gone");
});

test("a component stopped because another one failed was not asked to; two crashes at once keep both codes", { timeout: 60000 }, async () => {
  const { dir, web } = await make();
  writeFileSync(join(dir, "web", "server.mjs"), "process.exitCode = 6;\n");
  const r = spawnSync(process.execPath, [runScript, "--timeout", "20"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 1);
  const exits = () => slotFile(dir, 0).exited.map((e) => [e.name, e.exitCode, e.asked]).sort();
  assert.deepEqual(exits(), [["srv", "signal", false], ["web", 6, false]]);

  for (const [name, code] of [["srv", 8], ["web", 9]]) writeFileSync(join(dir, name, "server.mjs"), `${SERVER}import { existsSync } from "node:fs";\nsetInterval(() => existsSync("../die") && process.exit(${code}), 10);\n`);
  const { child } = track(await start(dir));
  const ended = new Promise((done) => child.once("exit", done));
  writeFileSync(join(dir, "die"), "");
  await ended;
  assert.ok(await waitFree(web));
  assert.deepEqual(exits(), [["srv", 8, false], ["web", 9, false]]);
  assert.ok(slotFile(dir, 0).stoppedAt);
});

test("Ctrl+C while the services start: no component is spawned after it", { timeout: 60000 }, async () => {
  const { dir, port } = await withService();
  writeFileSync(join(dir, "srv", "server.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync("../spawned", String(process.pid));\n${SERVER}`);
  // The lock held for 1.5 s from the Ctrl+C on: the end waits, the start would go on.
  const script = join(dir, "interrupted.mjs");
  writeFileSync(
    script,
    `import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { main } from ${JSON.stringify(pathToFileURL(runScript).href)};
const lock = ".git/selo/slots.lock";
const take = () => { for (;;) try { return mkdirSync(lock); } catch {} };
const out = (l) => {
  if (!l.startsWith("store  port")) return;
  take();
  writeFileSync(lock + "/pid", String(process.pid));
  setTimeout(() => rmSync(lock, { recursive: true }), 1500);
  process.emit("SIGINT");
};
await main(["srv"], { out });
`,
  );
  const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  const spawned = existsSync(join(dir, "spawned"));
  if (spawned) pids.push(Number(readFileSync(join(dir, "spawned"), "utf8")));
  assert.deepEqual([r.status, spawned], [0, false], r.stderr);
  assert.deepEqual(slotFile(dir, 0).components, []);
  assert.equal(await portFree(port), false, "the service stays");
});

test("a service already answering is reused and never stopped", { timeout: 60000 }, async () => {
  const { dir, port } = await withService();
  const external = createServer((c) => c.on("error", () => {})).listen(port);
  try {
    const { run } = track(await start(dir, runScript, process.env, ["srv"]));
    assert.deepEqual(run.services, [{ name: "store", port, started: false }]);
    assert.equal(serviceFile(dir), null);
    assert.match(stopRun(dir, ["store"]), /left running/);
    stopRun(dir);
    assert.equal(external.listening && (await portFree(port)), false);
  } finally {
    external.close();
  }
});

test("fixed_ports: slot 0 only, a second checkout refused with code 3, then served once the first stops", { timeout: 60000 }, async () => {
  const { dir, base } = await make({ yaml: "fixed_ports: true\n" });
  const other = worktree(dir);
  track(await start(dir, runScript, process.env, ["srv"]));
  const r = spawnSync(process.execPath, [runScript, "srv"], { cwd: other, encoding: "utf8" });
  assert.equal(r.status, 3);
  assert.ok(r.stdout.includes(slotFile(dir, 0).root), r.stdout);
  stopRun(dir);
  assert.ok(await waitFree(base));
  const second = track(await start(other, runScript, process.env, ["srv"]));
  assert.deepEqual([second.run.slot, second.run.components[0].url], [0, `http://localhost:${base}`]);
  stopRun(other);
  assert.ok(await waitFree(base));

  const squatter = createServer().listen(base);
  try {
    const taken = spawnSync(process.execPath, [runScript, "srv"], { cwd: dir, encoding: "utf8" });
    assert.deepEqual([taken.status, /is taken by another process/.test(taken.stderr)], [1, true]);
  } finally {
    squatter.close();
  }
});

test("withLock: many processes at once, none fails", { timeout: 60000 }, async () => {
  const { dir } = await make();
  const lockDir = join(dir, ".git", "selo");
  const counter = join(dir, "n");
  writeFileSync(counter, "0");
  const code = `import { withLock } from ${JSON.stringify(new URL("../scripts/slots.mjs", import.meta.url).href)};\nimport { readFileSync, writeFileSync } from "node:fs";\nfor (let i = 0; i < 25; i++) await withLock(${JSON.stringify(lockDir)}, async () => writeFileSync(${JSON.stringify(counter)}, String(Number(readFileSync(${JSON.stringify(counter)}, "utf8")) + 1)));`;
  const errors = await Promise.all(
    Array.from({ length: 6 }, () => new Promise((done) => {
      const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      p.once("exit", () => done(err));
    })),
  );
  assert.deepEqual(errors.filter(Boolean), []);
  assert.equal(readFileSync(counter, "utf8"), "150");
  assert.equal(await withLock(lockDir, async () => "free"), "free");
});

test("withLock: a lock whose holder has not written its pid yet is waited for, never stolen", { timeout: 60000 }, async () => {
  const { dir } = await make();
  const lockDir = join(dir, ".git", "selo");
  const lock = join(lockDir, "slots.lock");
  mkdirSync(lock, { recursive: true });
  writeFileSync(join(lock, "pid"), "");
  await assert.rejects(withLock(lockDir, async () => "stolen", { timeoutMs: 300 }), /held by another run/);
  rmSync(lock, { recursive: true });
});

// ---------- stoppedBy ----------

// The tests run inside a session: who asks is set here, never inherited.
const as = (vars) => {
  const env = { ...process.env, ...vars };
  for (const k of ["SELO_STARTED_BY", "CLAUDE_CODE_SESSION_ID"]) if (!(k in vars)) delete env[k];
  return env;
};
const STOPPERS = [
  ["a session", { CLAUDE_CODE_SESSION_ID: "stopper" }, { kind: "session", sessionId: "stopper" }],
  ["Selo Ops, from a session", { SELO_STARTED_BY: "selo-ops", CLAUDE_CODE_SESSION_ID: "stopper" }, { kind: "selo-ops" }],
  ["a terminal", {}, { kind: "terminal" }],
];
const starter = { CLAUDE_CODE_SESSION_ID: "starter" };
const runAs = (dir, vars, args) => spawnSync(process.execPath, [runScript, ...args], { cwd: dir, encoding: "utf8", env: as(vars) });

for (const [who, vars, expected] of STOPPERS) {
  test(`stoppedBy, stopped by ${who}: a component and a service`, { timeout: 60000 }, async () => {
    const { dir } = await withService();
    const { child } = track(await start(dir, runScript, as(starter), ["srv"]));
    const ended = new Promise((done) => child.once("exit", done));
    assert.equal(runAs(dir, vars, ["--stop", "srv"]).status, 0);
    await ended; // its supervisor saw the exit, and wrote nothing over it
    const [gone] = slotFile(dir, 0).exited;
    assert.deepEqual([gone.name, gone.asked, gone.stoppedBy, gone.startedBy], ["srv", true, expected, { kind: "session", sessionId: "starter" }]);

    assert.equal(runAs(dir, vars, ["--stop", "store"]).status, 0);
    const svc = serviceFile(dir);
    assert.deepEqual([svc.asked, svc.stoppedBy, svc.startedBy, !!svc.exitedAt], [true, expected, { kind: "session", sessionId: "starter" }, true]);
    await until(() => !isAlive(svc.pid), "the keeper gone");
    assert.deepEqual(serviceFile(dir), svc);

    // Started again: nothing left of the stop.
    track(await start(dir, runScript, as(starter), ["srv"]));
    assert.deepEqual(slotFile(dir, 0).exited, []);
    assert.deepEqual(["stoppedBy", "asked", "exitedAt"].filter((k) => k in serviceFile(dir)), []);
    stopRun(dir);
  });
}

test("stoppedBy: a crash has none, a component's or a service's; a Ctrl+C gives the run's own", { timeout: 60000 }, async () => {
  const { dir, port } = await withService('require("node:net").createServer((c) => { c.on("data", () => process.exit(3)); c.on("error", () => {}); }).listen(PORT)');
  writeFileSync(join(dir, "srv", "server.mjs"), SERVER.replace('s.end("x")', 'q.url === "/die" ? process.exit(7) : s.end()'));
  const { run } = track(await start(dir, runScript, as(starter), ["srv"]));
  await fetch(`${run.components[0].url}/die`).catch(() => {});
  const gone = await until(() => slotFile(dir, 0).exited[0], "the crash recorded");
  assert.deepEqual([gone.exitCode, gone.asked, "stoppedBy" in gone], [7, false, false]);
  await fetch(`http://localhost:${port}`).catch(() => {});
  const svc = await until(() => serviceFile(dir)?.exitedAt && serviceFile(dir), "the service's crash recorded");
  assert.deepEqual([svc.exitCode, svc.asked, "stoppedBy" in svc], [3, false, false]);

  const script = join(dir, "interrupted.mjs");
  writeFileSync(script, `import { main } from ${JSON.stringify(pathToFileURL(runScript).href)};\nawait main(["web"], { out: (l) => l.startsWith("SELO_RUN") && process.emit("SIGINT") });\n`);
  assert.equal(spawnSync(process.execPath, [script], { cwd: dir, env: as(starter) }).status, 0);
  const web = slotFile(dir, 0).exited.find((e) => e.name === "web");
  assert.deepEqual([web.asked, web.stoppedBy], [true, { kind: "session", sessionId: "starter" }]);
});

// Runs run.mjs with the kill of some pids ("all" of them) refused, signal 0 (is it alive?) aside.
const refusing = (dir, refused, args) => {
  const script = join(dir, "refused.mjs");
  writeFileSync(
    script,
    `import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const refused = ${JSON.stringify(refused)};
const [exec, kill] = [cp.execFileSync, process.kill];
const check = (pid) => { if (refused === "all" || refused.includes(Math.abs(Number(pid)))) throw Object.assign(new Error("EPERM"), { code: "EPERM" }); };
cp.execFileSync = (file, ...a) => { if (file === "taskkill") check(a[0][1]); return exec(file, ...a); };
process.kill = (pid, signal) => { if (signal !== 0) check(pid); return kill.call(process, pid, signal); };
syncBuiltinESMExports();
const { main } = await import(${JSON.stringify(pathToFileURL(runScript).href)});
process.exitCode = await main(${JSON.stringify(args)});
`,
  );
  return spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", env: as({}) });
};

test("a refused kill leaves no exit record, of a component or a service; --stop says so, exit 1", { timeout: 60000 }, async () => {
  const { dir } = await withService();
  track(await start(dir, runScript, as(starter), ["srv"]));
  await until(() => serviceFile(dir)?.readyAt, "readyAt");
  const [slot, svc] = [slotFile(dir, 0), serviceFile(dir)];
  const r = refusing(dir, "all", ["--stop", "srv", "store"]);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /store: could not be stopped/);
  assert.match(r.stdout, /srv \(dev\) could not be stopped/);
  assert.deepEqual([slotFile(dir, 0), serviceFile(dir)], [slot, svc]);
  stopRun(dir);
});

// A run starting, as its record shows it: srv up, web claimed and not spawned (its pid its supervisor's). The
// processes are the test's own, idle.
const starting = async ({ srvDead = false } = {}) => {
  const { dir } = await make();
  const idle = () => {
    const p = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e9)"], { stdio: "ignore", detached: process.platform !== "win32" });
    pids.push(p.pid);
    return p;
  };
  const [supervisor, srv] = [idle(), idle()];
  if (srvDead) {
    const gone = new Promise((done) => srv.once("exit", done));
    srv.kill();
    await gone;
  }
  const entry = (name, pid) => ({ name, mode: "dev", url: "u", pid, startedAt: new Date().toISOString(), readyAt: null, supervisor: supervisor.pid, startedBy: { kind: "terminal" }, log: "l" });
  mkdirSync(join(dir, ".git", "selo", "slots"), { recursive: true });
  const rec = { v: 2, slot: 0, root: normRoot(dir), pid: supervisor.pid, boot: bootTime(), startedAt: "t", stoppedAt: null, components: [entry("srv", srv.pid), entry("web", supervisor.pid)], exited: [] };
  writeFileSync(join(dir, ".git", "selo", "slots", "0.json"), JSON.stringify(rec));
  return { dir, supervisor, srv, rec };
};
const exitsOf = (dir) => slotFile(dir, 0).exited.map((e) => [e.name, e.asked, e.stoppedBy]);
const opsVars = { SELO_STARTED_BY: "selo-ops" };

test("--stop of a component not spawned yet: its running sibling is stopped by the same asker, a dead one crashed", { timeout: 60000 }, async () => {
  const up = await starting();
  assert.equal(runAs(up.dir, opsVars, ["--stop", "web"]).status, 0);
  assert.deepEqual(exitsOf(up.dir), [["srv", true, { kind: "selo-ops" }]]);
  assert.deepEqual(slotFile(up.dir, 0).components, []);
  await until(() => !isAlive(up.srv.pid) && !isAlive(up.supervisor.pid), "both gone");

  const down = await starting({ srvDead: true });
  assert.equal(runAs(down.dir, opsVars, ["--stop", "web"]).status, 0);
  assert.deepEqual(exitsOf(down.dir), [["srv", false, undefined]]);
});

test("--stop with one kill refused: a refused supervisor leaves its run whole, a refused sibling stays recorded", { timeout: 60000 }, async () => {
  const a = await starting();
  const r = refusing(a.dir, [a.supervisor.pid], ["--stop", "web"]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(slotFile(a.dir, 0), a.rec);
  assert.ok(isAlive(a.srv.pid));

  const b = await starting();
  assert.equal(refusing(b.dir, [b.srv.pid], ["--stop", "web"]).status, 1);
  assert.deepEqual([slotFile(b.dir, 0).components.map((c) => c.name), exitsOf(b.dir), isAlive(b.srv.pid)], [["srv"], [], true]);
  await until(() => !isAlive(b.supervisor.pid), "the supervisor gone");
});

test("--stop of a component spawned and not answering yet: its sibling carries the same asker", { timeout: 60000 }, async () => {
  const { dir } = await make();
  writeFileSync(join(dir, "web", "server.mjs"), "setInterval(() => {}, 1e9);\n");
  const child = spawn(process.execPath, [runScript, "--timeout", "40"], { cwd: dir, env: as(starter), stdio: "ignore" });
  pids.push(child.pid);
  const ended = new Promise((done) => child.once("exit", done));
  await until(() => {
    try {
      const web = slotFile(dir, 0).components.find((c) => c.name === "web");
      return web.pid !== web.supervisor;
    } catch {
      return false; // not written yet
    }
  }, "web spawned");
  assert.equal(runAs(dir, opsVars, ["--stop", "web"]).status, 0);
  assert.equal(await ended, 1);
  assert.deepEqual(exitsOf(dir).sort(), [["srv", true, { kind: "selo-ops" }], ["web", true, { kind: "selo-ops" }]]);
});
