#!/usr/bin/env node
// The one instance of the app of a project with `fixed_ports: true` (`server` BR-12 to BR-16): who has it, the turns of
// the browser tests and the places that wait, in {git-common-dir}/selo/instance.json, under the slots' lock (the
// contract: docs/runs.md). This file alone writes it; run.mjs and landing.mjs call it, Selo Ops runs its commands.
//
// CLI, from any checkout of the project; prints one JSON answer, with a `message`:
//   node instance.mjs status            who holds it, the turn, the loan, the places in order; read only
// In a session (CLAUDE_CODE_SESSION_ID), by the one that leads the work:
//   node instance.mjs claim             asks for it, before its browser test. Exit 0 `given` (the turn is kept from now on, before
//       any server runs), or `free` on a project whose checkouts each have their slot. Exit 3 `waiting`: a place taken
//       (`rank`), Selo Ops resumes the session when its turn comes; or `held`: no Selo Ops to resume it, no place, ask the person
//   node instance.mjs release           gives the turn back (the servers the test started stopped), or leaves the place
//   node instance.mjs lend --agreed     the person said yes in the session to the question naming who holds it, never a subagent nor
//       ` --questions none` (rules-run.md, « The one instance »), no Selo Ops able to resume it: the app that holds the
//       instance stopped, the turn given; `release` starts that app again. Refused when Selo Ops can: the person's click there
// By Selo Ops only (SELO_STARTED_BY=selo-ops, never inside a Claude session):
//   node instance.mjs give {session} | give --branch {branch}   its turn, when the instance is free for it; else exit 3 `held`
//   node instance.mjs lend {session} [--foreign '[{"name","root","port","pid"}]']   « Tu peux prendre la main »: the app stopped, the
//       turn given, the servers to start again recorded; behind another browser test, `next`: its place put first.
//       Programs outside selo hold the ports: exit 4 `foreign`, nothing stopped, unless `--foreign` names them all, confirmed
//   node instance.mjs pass {session}    a turn nobody took: back to its place, at its rank
//   node instance.mjs release {session} a session stopped, archived, ended…
//   node instance.mjs returned          the lent servers run again, or cannot: the loan is over
// Exit 1 on an error or a refusal (`refused`, its `reason`), 2 on bad arguments, 6 when the session or the branch has no place.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { headBranch, readManifest } from "./manifest.mjs";
import { killTree, launchDetached, listenersOn, now, portFree, startedBy, stopComponents } from "./processes.mjs";
import { isAlive, isLive, normRoot, readSlots, seloDir, withLock } from "./slots.mjs";

export const EXIT = { held: 3, waiting: 3, foreign: 4, refused: 1, missing: 6 };
const RUN = fileURLToPath(new URL("./run.mjs", import.meta.url));
const RESTART_MS = 120000; // a loan the plugin gives back itself: past it, its restart failed
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the project, the record ----------

// `manifest`: a resolved one, its `fixedPorts` true. `main`: the project in the main checkout.
export const instanceOf = (manifest) => {
  const at = (flag) => execFileSync("git", ["rev-parse", flag], { cwd: manifest.root, encoding: "utf8" }).trim();
  const dir = seloDir(manifest.root);
  const top = resolve(dir, "..", "..");
  const ports = manifest.components.flatMap((c) => [c.commands.serve && c.port, c.commands.demo && c.demoPort]).filter(Boolean);
  const ctx = { dir, root: normRoot(manifest.root), main: normRoot(join(top, at("--show-prefix"))), up: at("--show-cdup"), ports };
  // The branch under test in the main checkout (rules-under-test.md): registered, and not on its base branch.
  ctx.tested = () => {
    const branch = headBranch(top);
    const entry = branch && jsonFiles(join(dir, "landings")).find((e) => e.branch === branch && e.baseBranch !== branch);
    return entry ? { branch, worktree: entry.worktree, root: ctx.main } : null;
  };
  ctx.testedRoot = () => ctx.tested()?.root ?? null;
  return ctx;
};

const jsonFiles = (dir) => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
    try {
      return JSON.parse(readFileSync(join(dir, f), "utf8"));
    } catch {
      return null; // a file being written
    }
  }).filter(Boolean);
};

const EMPTY = { v: 1, turn: null, tested: null, loan: null, places: [] };
const file = (ctx) => join(ctx.dir, "instance.json");
const readRecord = (ctx) => {
  try {
    return { ...EMPTY, ...JSON.parse(readFileSync(file(ctx), "utf8")) };
  } catch {
    return structuredClone(EMPTY);
  }
};
const writeRecord = (ctx, rec) => {
  mkdirSync(ctx.dir, { recursive: true });
  writeFileSync(file(ctx), JSON.stringify(rec, null, 2) + "\n");
};

export const holdsTurn = (ctx, sessionId) => !!sessionId && readRecord(ctx).turn?.sessionId === sessionId;

const isSession = (sessionId) => (p) => p.kind === "session" && p.sessionId === sessionId;
const isBranch = (branch) => (p) => p.kind === "branch" && p.branch === branch;
const liveRun = (ctx) => readSlots(ctx.dir).find((r) => r.slot === 0 && isLive(r)) ?? null;
// The app of the branch under test that this session did not start: only the person has it stopped (`server` BR-14).
export const othersOnTested = (ctx, asker, pick = () => true) => {
  const run = asker.kind === "session" ? liveRun(ctx) : null;
  return run && run.root === ctx.testedRoot() ? run.components.filter((c) => pick(c) && isAlive(c.pid) && c.startedBy?.sessionId !== asker.sessionId) : [];
};
const portsTaken = async (ctx) => (await Promise.all(ctx.ports.map(async (p) => ((await portFree(p)) ? null : p)))).filter(Boolean);
const portsFreed = async (ctx) => {
  for (let i = 0; i < 20 && (await portsTaken(ctx)).length; i++) await sleep(250);
};

// ---------- is Selo Ops there ----------

// "resumes": it can send this session its turn; "there": it runs, and cannot resume it; "none": none answers, or one from
// before the queue. Asked again for 30 s while it restarts, as selo-ops-mcp.mjs does.
const askOps = async (sessionId) => {
  const base = (process.env.SELO_OPS_URL || "http://127.0.0.1:3900").replace(/\/+$/, "");
  const until = Date.now() + (Number(process.env.SELO_OPS_RETRY_MS) || 30000);
  for (;; await sleep(500)) {
    const isLast = Date.now() >= until;
    try {
      const res = await fetch(`${base}/v1/instance-queue${sessionId ? `?session=${encodeURIComponent(sessionId)}` : ""}`, { headers: { Connection: "close" }, signal: AbortSignal.timeout(10000) });
      const text = await res.text();
      if (res.status === 503 && res.headers.has("retry-after") && !isLast) continue;
      const canResume = res.ok ? JSON.parse(text)?.canResume : null;
      return typeof canResume !== "boolean" ? "none" : canResume ? "resumes" : "there";
    } catch (e) {
      if (isLast || !["ECONNREFUSED", "ECONNRESET", "UND_ERR_SOCKET"].includes(e.cause?.code)) return "none";
    }
  }
};

// A live Claude process has this session's id (~/.claude/sessions/*.json; SELO_CLAUDE_HOME in the tests); a folder that
// cannot be read proves nothing.
const isSessionLive = (sessionId) => {
  const dir = join(process.env.SELO_CLAUDE_HOME || join(homedir(), ".claude"), "sessions");
  return !existsSync(dir) || jsonFiles(dir).some((s) => s.sessionId === sessionId && isAlive(s.pid));
};

// ---------- one step on the record ----------

const ASK = Symbol("ask Selo Ops");

// The turn over: the servers its test started stopped, the loan now to give back.
const endTurn = (rec, ctx) => {
  const { sessionId, since } = rec.turn;
  const run = liveRun(ctx);
  if (run) stopComponents(ctx.dir, run.root, (c) => c.startedBy?.sessionId === sessionId && c.startedAt >= since);
  rec.turn = null;
  giveBackLoan(rec, ctx);
};
const giveBackLoan = (rec, ctx) => {
  if (!rec.loan) return;
  const isOver = !rec.loan.servers.length || (rec.loan.by === "session" && !existsSync(rec.loan.from.root));
  rec.loan = isOver ? null : { ...rec.loan, returningSince: now() };
  if (rec.loan?.by === "session") ctx.restart = rec.loan;
};

// What is void, dropped: the place, the hold and the loan of a branch the main checkout left; without Selo Ops, the turn of a
// session no process runs any more, and a restart that never came.
const settle = (rec, ctx, ops, sessionId) => {
  const branch = ctx.tested()?.branch;
  if (rec.tested && rec.tested.branch !== branch) rec.tested = null;
  if (rec.loan?.from.kind === "branch" && rec.loan.from.branch !== branch) rec.loan = null;
  rec.places = rec.places.filter((p) => p.kind !== "branch" || p.branch === branch);
  if (rec.loan?.by === "session" && rec.loan.returningSince && Date.now() - Date.parse(rec.loan.returningSince) > RESTART_MS) rec.loan = null;
  if (rec.turn && rec.turn.sessionId !== sessionId && !isSessionLive(rec.turn.sessionId)) {
    if (ops === undefined) return ASK;
    if (ops === "none") endTurn(rec, ctx);
  }
  return null;
};

// Runs `job(rec, ops)` under the slots' lock, the record settled before and written after when it changed. `ops`: what
// askOps said, undefined until a step returns ASK: it is then asked with the lock released, and the step starts again.
// `sessionId`: the session that acts, when one does.
export const locked = async (ctx, job, { sessionId, ops } = {}) => {
  for (;;) {
    ctx.restart = null;
    const result = await withLock(ctx.dir, async () => {
      const rec = readRecord(ctx);
      const answer = settle(rec, ctx, ops, sessionId) ?? (await job(rec, ops));
      // Compared with the file, which a loan writes before it stops anything.
      if (answer !== ASK && JSON.stringify(rec) !== JSON.stringify(readRecord(ctx))) writeRecord(ctx, rec);
      return answer;
    });
    if (result !== ASK) {
      if (ctx.restart) await restart(ctx, ctx.restart);
      return result;
    }
    ops = await askOps(sessionId);
  }
};

// The lent servers started again by the plugin, no Selo Ops being there to do it: their run ends the loan (run.mjs).
const restart = async (ctx, loan) => {
  await portsFreed(ctx);
  const { CLAUDE_CODE_SESSION_ID, SELO_STARTED_BY, ...env } = process.env;
  for (const mode of new Set(loan.servers.map((s) => s.mode))) {
    const names = loan.servers.filter((s) => s.mode === mode).map((s) => s.name);
    launchDetached([RUN, ...names, ...(mode === "demo" ? ["--demo"] : [])], { cwd: loan.from.root, env });
  }
};

// ---------- who has it ----------

const holderOf = async (rec, ctx) => {
  if (rec.turn) return { kind: "session", sessionId: rec.turn.sessionId, root: rec.turn.root, since: rec.turn.since };
  if (rec.loan) return { ...rec.loan.from, isReturning: true };
  const tested = ctx.tested();
  const run = liveRun(ctx);
  // The app of another checkout has the ports, even behind a branch under test.
  if (tested && (!run || run.root === tested.root) && !rec.places.some(isBranch(tested.branch))) return { kind: "branch", ...tested, since: rec.tested?.since ?? null };
  if (run) return { kind: "app", root: run.root, branch: headBranch(resolve(run.root, ctx.up)), since: run.startedAt, startedBy: run.components.find((c) => isAlive(c.pid))?.startedBy ?? null };
  const ports = await portsTaken(ctx);
  return ports.length ? { kind: "foreign", ports, since: null } : null;
};

// Who keeps a session of `root` from testing: nobody when the branch under test or the app is this checkout's own.
const blockerOf = async (rec, ctx, root) => {
  const holder = await holderOf(rec, ctx);
  const isOwn = holder && ["branch", "app"].includes(holder.kind) && !holder.isReturning && holder.root === root;
  return isOwn ? null : holder;
};

// Who keeps `sessionId` (none: a terminal, Selo Ops) from starting servers in this checkout; a program outside selo is
// left to the check of the ports.
export const startBlock = async (rec, ctx, sessionId) => {
  if (rec.turn && rec.turn.sessionId === sessionId) {
    const run = liveRun(ctx);
    return run && run.root !== ctx.root ? { kind: "app", root: run.root } : null;
  }
  const holder = await holderOf(rec, ctx);
  return !holder || (holder.kind === "foreign" && !holder.isReturning) || (holder.kind !== "session" && holder.root === ctx.root) ? null : holder;
};

export const describe = (h) => {
  if (h.isWaiting) return h.kind === "branch" ? `the branch ${h.branch}, which waits first` : `the session ${h.sessionId}, which waits first`;
  const who = {
    session: () => `the browser test of the session ${h.sessionId} (${h.root})`,
    branch: () => `the branch ${h.branch} under test in ${h.root}`,
    app: () => `the app of ${h.branch ?? "a checkout"} running in ${h.root}`,
    foreign: () => `a program started outside selo (port ${h.ports.join(", ")})`,
  }[h.kind]();
  return h.isReturning ? `${who}, whose servers start again after a loan` : who;
};

// ---------- the steps ----------

const placeOf = (rec, match) => rec.places.findIndex(match);
const dropPlace = (rec, match) => (rec.places = rec.places.filter((p) => !match(p)));
const given = (rec, extra) => ({ action: "given", turn: rec.turn, loan: rec.loan, ...extra });
const held = (holder) => ({ action: "held", holder });
const NO_PLACE = { action: "missing", reason: "it has no place in the queue" };

const setTurn = (rec, sessionId, root, given) => {
  const at = placeOf(rec, isSession(sessionId));
  rec.turn = { sessionId, root, since: now(), given, ...(at >= 0 && { rank: at, waitedSince: rec.places[at].since }) };
  dropPlace(rec, isSession(sessionId));
};

export const claim = (ctx, sessionId) =>
  locked(ctx, async (rec, ops) => {
    if (rec.turn?.sessionId === sessionId) return given(rec);
    const mine = isSession(sessionId);
    const at = placeOf(rec, mine);
    const blocker = await blockerOf(rec, ctx, ctx.root);
    // In order of arrival, unless it tests on what its own checkout already runs.
    const first = blocker || (await holderOf(rec, ctx)) ? null : (at < 0 ? rec.places : rec.places.slice(0, at))[0];
    if ((blocker || first) && ops === undefined) return ASK;
    if (!blocker && (!first || ops === "none")) {
      setTurn(rec, sessionId, ctx.root, "claim");
      return given(rec);
    }
    const holder = blocker ?? { ...first, isWaiting: true };
    if (ops !== "resumes") {
      dropPlace(rec, mine);
      return held(holder);
    }
    if (at < 0) rec.places.push({ kind: "session", sessionId, root: ctx.root, since: now() });
    return { action: "waiting", rank: (at < 0 ? rec.places.length : at + 1), holder };
  }, { sessionId });

// `since`: that turn alone, not one the session took since.
export const release = (ctx, sessionId, { since } = {}) =>
  locked(ctx, async (rec) => {
    if (rec.turn?.sessionId === sessionId) {
      if (since && rec.turn.since !== since) return { action: "nothing" };
      endTurn(rec, ctx);
      return { action: "released", loan: rec.loan };
    }
    const had = placeOf(rec, isSession(sessionId)) >= 0;
    dropPlace(rec, isSession(sessionId));
    return { action: had ? "left" : "nothing" };
  }, { sessionId, ops: "there" });

const give = (ctx, { sessionId, branch }) =>
  locked(ctx, async (rec) => {
    if (branch) {
      if (rec.tested?.branch === branch) return { action: "given", tested: rec.tested };
      if (placeOf(rec, isBranch(branch)) < 0) return NO_PLACE;
      // The app the person runs is no obstacle to their own test.
      if (rec.turn || rec.loan) return held(await holderOf(rec, ctx));
      dropPlace(rec, isBranch(branch));
      rec.tested = { branch, since: now() };
      return { action: "given", tested: rec.tested };
    }
    if (rec.turn?.sessionId === sessionId) return given(rec);
    const place = rec.places.find(isSession(sessionId));
    if (!place) return NO_PLACE;
    const blocker = await blockerOf(rec, ctx, place.root);
    if (blocker) return held(blocker);
    setTurn(rec, sessionId, place.root, "selo-ops");
    return given(rec);
  }, { ops: "there" });

const pass = (ctx, sessionId) =>
  locked(ctx, async (rec) => {
    const { turn } = rec;
    if (turn?.sessionId !== sessionId) return { action: "nothing" };
    endTurn(rec, ctx);
    rec.places.splice(turn.rank ?? 0, 0, { kind: "session", sessionId, root: turn.root, since: turn.waitedSince ?? turn.since });
    return { action: "passed", loan: rec.loan };
  }, { ops: "there" });

const returned = (ctx) =>
  locked(ctx, async (rec) => {
    if (!rec.loan?.returningSince) return { action: "nothing" };
    rec.loan = null;
    return { action: "returned" };
  }, { ops: "there" });

// `agreed`: the session itself, on the person's answer; else Selo Ops, on their click.
const lend = async (ctx, sessionId, { agreed = false, foreign = [] } = {}) => {
  const result = await locked(ctx, async (rec, ops) => {
    if (ops === undefined) return ASK;
    if (ops === "resumes") return { action: "refused", reason: "Selo Ops can resume this session: the person hands the instance over there, with « Tu peux prendre la main »" };
    if (rec.turn?.sessionId === sessionId) return given(rec);
    const at = placeOf(rec, isSession(sessionId));
    if (!agreed && at < 0) return NO_PLACE;
    if (rec.turn) {
      if (agreed) return held(await holderOf(rec, ctx)); // a browser test under way is never cut
      rec.places.unshift(...rec.places.splice(at, 1));
      return { action: "next", rank: 1, holder: await holderOf(rec, ctx) };
    }
    const by = agreed ? "session" : "selo-ops";
    const root = agreed ? ctx.root : rec.places[at].root;
    if (!(await blockerOf(rec, ctx, root))) {
      setTurn(rec, sessionId, root, by);
      return given(rec);
    }
    const holder = await holderOf(rec, ctx);
    const run = liveRun(ctx);
    const running = (run?.components ?? []).filter((c) => isAlive(c.pid));
    const known = new Set(running.map((c) => Number(new URL(c.url).port)));
    const strangers = (await portsTaken(ctx)).filter((p) => !known.has(p));
    const unknown = strangers.filter((p) => !foreign.some((f) => f.port === p));
    if (unknown.length) return { action: "foreign", ports: unknown, holder, reason: `a program started outside selo holds port ${unknown.join(", ")}: it is not stopped` };
    // Read last: Selo Ops looked before the lock, and a pid may be another program's since.
    const gone = foreign.find((f) => !listenersOn(f.port).includes(f.pid));
    if (gone) return { action: "refused", reason: `the process ${gone.pid} of ${gone.name} no longer holds port ${gone.port}: look again at what does` };
    const before = structuredClone(rec);
    const servers = [...running.map(({ name, mode }) => ({ name, mode })), ...foreign.map(({ name }) => ({ name, mode: "dev" }))];
    // Not started again yet since the loan before this one: still to be.
    const pending = (rec.loan?.servers ?? []).filter((s) => !servers.some((o) => o.name === s.name && o.mode === s.mode));
    const { isReturning, ...from } = holder;
    setTurn(rec, sessionId, root, by);
    rec.loan = { from: { ...from, root: from.root ?? normRoot(foreign[0].root) }, to: sessionId, by, since: now(), servers: [...pending, ...servers] };
    writeRecord(ctx, rec); // before the first kill: whatever happens then, what to start again is known
    const refused = [
      ...foreign.filter((f) => !killTree(f.pid)), // first: just read
      ...(run ? stopComponents(ctx.dir, run.root, () => true)?.refused ?? [] : []),
    ];
    if (!refused.length) return given(rec);
    // Nothing given: those already stopped start again.
    const loan = { ...rec.loan, servers: rec.loan.servers.filter((s) => !refused.some((r) => r.name === s.name)) };
    Object.assign(rec, before, { loan });
    giveBackLoan(rec, ctx);
    return { action: "refused", reason: `could not be stopped: ${refused.map((r) => `${r.name} (pid ${r.pid})`).join(", ")}` };
  }, { sessionId: agreed ? sessionId : undefined, ops: agreed ? undefined : "there" });
  if (result.action === "given" && result.loan) await portsFreed(ctx);
  return result;
};

const status = (ctx) =>
  withLock(ctx.dir, async () => {
    const rec = readRecord(ctx);
    settle(rec, ctx, "there");
    return { action: "status", holder: await holderOf(rec, ctx), turn: rec.turn, tested: rec.tested, loan: rec.loan, places: rec.places.map((p, i) => ({ ...p, rank: i + 1 })) };
  });

// ---------- the branch under test (landing.mjs) ----------

const fixedPorts = (cwd) => {
  const manifest = readManifest(cwd);
  return manifest.fixedPorts ? instanceOf(manifest) : null;
};

// `test`, its update done: the branch holds the instance, or takes a place behind the tests under way or waiting. `isNew`: this
// `test` put the branch there; else a branch with no record holds it already. Null on a project with slots.
export const placeBranch = async (cwd, { isNew }) => {
  const ctx = fixedPorts(cwd);
  if (!ctx) return null;
  return locked(ctx, async (rec, ops) => {
    const { branch, worktree, root } = ctx.tested();
    const at = placeOf(rec, isBranch(branch));
    if (at >= 0) return { action: "waiting", rank: at + 1 };
    if (rec.tested) return { action: "holds" };
    const isTaken = isNew && (rec.turn || rec.loan || (ops !== "none" && rec.places.length));
    if (isTaken && ops === undefined) return ASK;
    if (isTaken) return { action: "waiting", rank: rec.places.push({ kind: "branch", branch, worktree, root, since: now() }) };
    rec.tested = { branch, since: now() };
    return { action: "holds" };
  });
};
// `untest` by a session, before anything moves: the names of the branch's servers it did not start.
export const keptFromSession = (cwd) => {
  const ctx = fixedPorts(cwd);
  return ctx ? othersOnTested(ctx, startedBy()).map((c) => c.name) : [];
};
// `untest`: what the branch held or waited for is void, before it is tested again.
export const leaveBranch = async (cwd) => {
  const ctx = fixedPorts(cwd);
  if (ctx) await locked(ctx, async () => null, { ops: "there" });
};

// ---------- the command ----------

const messageOf = (r) =>
  ({
    given: () => "The instance is given.",
    free: () => "Each checkout of this project has its slot: nothing to wait for.",
    waiting: () => `The instance is taken by ${describe(r.holder)}. Place ${r.rank} in the queue: Selo Ops resumes this session when its turn comes, end the turn.`,
    held: () => `The instance is taken by ${describe(r.holder)}.`,
    next: () => `The instance is taken by ${describe(r.holder)}: this session is the next one.`,
  })[r.action]?.() ?? r.reason ?? r.action;

export const main = async (argv, { cwd = process.cwd(), env = process.env, out = (l) => console.log(l) } = {}) => {
  const [command, ...rest] = argv;
  const option = (name) => (rest.includes(name) ? rest.splice(rest.indexOf(name), 2)[1] ?? "" : null);
  const [branch, foreignJson] = [option("--branch"), option("--foreign")];
  const agreed = rest.includes("--agreed") && !!rest.splice(rest.indexOf("--agreed"), 1);
  const [named] = rest;
  const session = env.CLAUDE_CODE_SESSION_ID || null;
  const only = { status: 0, claim: 0, release: 1, returned: 0, give: branch === null ? 1 : 0, lend: agreed ? 0 : 1, pass: 1 }[command];
  const isMisused =
    only === undefined || rest.length > only || (only === 1 && command !== "release" && !named) || named?.startsWith("-") ||
    branch === "" || foreignJson === "" || (branch && command !== "give") || (agreed && command !== "lend") || (foreignJson && (command !== "lend" || agreed));
  if (isMisused) {
    process.stderr.write("usage: node instance.mjs status | claim | release [{session}] | lend --agreed | lend {session} [--foreign {json}] | give {session} | give --branch {branch} | pass {session} | returned\n");
    return 2;
  }
  const answer = (r) => {
    out(JSON.stringify({ ...r, message: messageOf(r) }, null, 2));
    return EXIT[r.action] ?? 0;
  };
  const refuse = (reason) => answer({ action: "refused", reason });
  if (["give", "pass", "returned"].includes(command) || (command === "lend" && !agreed)) {
    if (session) return refuse("no session gives a turn nor the person's agreement: they click « Tu peux prendre la main » in Selo Ops");
    if (startedBy(env).kind !== "selo-ops") return refuse("only Selo Ops runs this command");
  }
  if ((command === "claim" || agreed) && !session) return refuse("run it inside a Claude session (CLAUDE_CODE_SESSION_ID)");
  if (command === "release" && session && named && named !== session) return refuse("a session gives back its own turn only");
  if (command === "release" && !session && !named) return refuse("name the session");

  const ctx = fixedPorts(cwd);
  if (!ctx) return answer({ action: "free" });
  if (command === "status") return answer(await status(ctx));
  if (command === "claim") return answer(await claim(ctx, session));
  if (command === "release") return answer(await release(ctx, named ?? session));
  if (command === "give") return answer(await give(ctx, { sessionId: named, branch }));
  if (command === "pass") return answer(await pass(ctx, named));
  if (command === "returned") return answer(await returned(ctx));
  return answer(await lend(ctx, named ?? session, { agreed, foreign: foreignJson ? JSON.parse(foreignJson) : [] }));
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => (process.exitCode = code),
    (e) => {
      process.stderr.write(`${e.message}\n`);
      process.exitCode = 1;
    },
  );
}
