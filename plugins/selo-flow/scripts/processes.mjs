// The processes behind the registry of runs (docs/runs.md): is a port free, who acts, stop a component and record it,
// start one that outlives its caller, who listens on a port. For run.mjs and instance.mjs.

import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { isAlive, isLive, readSlots, writeSlot } from "./slots.mjs";

export const now = () => new Date().toISOString();

const answers = (port, host) =>
  new Promise((done) => {
    const s = connect({ port, host });
    s.setTimeout(500, () => (s.destroy(), done(false)));
    s.once("connect", () => (s.destroy(), done(true)));
    s.once("error", () => done(false));
  });
// Both stacks: on Windows a server may hold the port on ::1 only, and a listen test would not see it.
export const portFree = async (port) => !(await answers(port, "127.0.0.1")) && !(await answers(port, "::1"));

// The pids that listen on a port, read now; none when the system does not say.
export const listenersOn = (port) => {
  try {
    const opts = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true };
    if (process.platform !== "win32") return execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], opts).split("\n").filter(Boolean).map(Number);
    // Its state's name follows the system's language: a listener is told by its remote port, 0.
    return execFileSync("netstat", ["-ano"], opts).split("\n").map((l) => l.trim().split(/\s+/)).filter(([proto, local, remote]) => proto === "TCP" && local.endsWith(`:${port}`) && remote.endsWith(":0")).map((l) => Number(l.at(-1)));
  } catch {
    return [];
  }
};

// When a process started, in ms, from the system; NaN when it does not say.
const processStart = (pid) => {
  try {
    const opts = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true, env: { ...process.env, LC_ALL: "C" } };
    return process.platform === "win32"
      ? parseInt(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `([DateTimeOffset](Get-Process -Id ${Number(pid)} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`], opts), 10)
      : Date.parse(execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], opts).trim());
  } catch {
    return NaN;
  }
};
// Is `pid` still the process recorded at `startedAt`: one that took the pid since started later. Null: the system does not say.
export const isRecorded = ({ pid, startedAt }) => {
  if (!isAlive(pid)) return false;
  const started = processStart(pid);
  if (Number.isNaN(started)) return isAlive(pid) ? null : false;
  return !startedAt || started <= Date.parse(startedAt) + 10000;
};

// False when the kill was refused, the process still there.
// shortcut: true after the fallback proves the head of the tree only (Windows, taskkill failed: a child it could
// not kill may live on, and taskkill's code does not tell it from one that ended meanwhile); list the tree if it bites.
export const killTree = (pid) => {
  if (!isAlive(pid)) return true;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid);
    } catch {
      return !isAlive(pid);
    }
  }
  return true;
};

// Who starts, or stops (`stoppedBy`), a component or a service: Selo Ops says so itself, and wins over the session it may run in.
export const startedBy = (env = process.env) =>
  env.SELO_STARTED_BY === "selo-ops" ? { kind: "selo-ops" } : env.CLAUDE_CODE_SESSION_ID ? { kind: "session", sessionId: env.CLAUDE_CODE_SESSION_ID } : { kind: "terminal" };

// Takes `gone` out of the record's components, each leaving its last exit in `exited`. One never spawned (its
// pid still its supervisor's) leaves none. `stoppedBy`: who asked for the stop, null when nobody did.
export const retire = (rec, gone, stoppedBy, exitCode = "signal") => {
  for (const c of gone) {
    const { pid, supervisor, readyAt, ...entry } = c;
    if (pid === supervisor) continue;
    rec.exited = [...(rec.exited ?? []).filter((e) => e.name !== c.name || e.mode !== c.mode), { ...entry, exitedAt: now(), exitCode, asked: !!stoppedBy, ...(stoppedBy && { stoppedBy }) }];
  }
  rec.components = rec.components.filter((c) => !gone.includes(c));
};
// Dead with nobody left to record its exit: while its supervisor lives, the exit code is that one's to write.
export const isStale = (c) => !isAlive(c.pid) && !isAlive(c.supervisor);

// Stops the components `pick` takes of the live run of `root`, and records it; null when none is live. The caller holds
// the lock. `hit`: those stopped, `refused`: those whose kill was refused, or whose pid cannot be proven theirs, still recorded.
export const stopComponents = (dir, root, pick) => {
  const rec = readSlots(dir).find((r) => r.root === root && isLive(r));
  if (!rec) return null;
  retire(rec, rec.components.filter(isStale), null);
  // A dead one just crashed: its supervisor is recording it.
  const picked = new Map(rec.components.filter((c) => pick(c) && isAlive(c.pid)).map((c) => [c, isRecorded(c)]));
  // Its pid another process's since: gone, nothing to kill.
  retire(rec, [...picked.keys()].filter((c) => picked.get(c) === false), null);
  const before = rec.components;
  const named = before.filter((c) => picked.has(c));
  // One not spawned yet is stopped by killing its supervisor, which takes the others it holds along; those already
  // dead crashed, and their supervisor will not be there to record it.
  const siblings = before.filter((c) => !named.includes(c) && named.some((n) => n.pid === n.supervisor && n.pid === c.supervisor));
  const crashed = siblings.filter((c) => !isAlive(c.pid));
  // Only the components: a supervisor ends by itself with its last child, and one still starting has
  // entries that carry its own pid.
  // Written before the kill, as a service's; those whose kill is refused are put back.
  retire(rec, named, startedBy());
  writeSlot(dir, rec);
  let refused = named.filter((c) => picked.get(c) === null || !killTree(c.pid));
  const taken = siblings.filter((c) => !refused.some((r) => r.pid === c.supervisor));
  retire(rec, taken.filter((c) => crashed.includes(c)), null);
  retire(rec, taken.filter((c) => !crashed.includes(c)), startedBy());
  // A later kill may have taken along one refused earlier.
  refused = [...refused, ...taken.filter((c) => !killTree(c.pid))].filter((c) => isAlive(c.pid));
  const hit = [...named, ...taken];
  rec.components = before.filter((c) => !hit.includes(c) || refused.includes(c));
  rec.exited = (rec.exited ?? []).filter((e) => !refused.some((c) => c.name === e.name && c.mode === e.mode));
  if (rec.components.length === 0) rec.stoppedAt = now();
  if (!rec.components.some((c) => c.mode === "demo")) rmSync(join(dir, "slots", `${rec.slot}.demo.lock`), { force: true });
  writeSlot(dir, rec);
  return { slot: rec.slot, hit: hit.filter((c) => !refused.includes(c) && !crashed.includes(c)), refused };
};

// A node process detached through one that exits at once: `taskkill /T` follows the parent pids, so one still child of
// its caller would die with it. Its pid; 0 when it could not be started.
export const launchDetached = (args, options) => {
  const script = `const c = require("node:child_process").spawn(process.execPath, ${JSON.stringify(args)}, { detached: true, stdio: "ignore", windowsHide: true }); c.unref(); console.log(c.pid ?? "")`;
  return Number(execFileSync(process.execPath, ["-e", script], { ...options, encoding: "utf8", windowsHide: true }));
};
