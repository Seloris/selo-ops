// Runs a project's components on this worktree's slot (selo 2.0 §4.8), behind /selo-flow:run, try and the
// project's selo-run.mjs. A slot shifts every port by 10 (slot 0 = the base ports), so one copy of the
// app runs per worktree, side by side. The slots are recorded in {git-common-dir}/selo/slots/{n}.json,
// shared by every worktree of the repository, and claimed under {git-common-dir}/selo/slots.lock. The services
// (selo.yaml) are one per repository, recorded in selo/services/. The files are a contract: docs/runs.md.
//
// CLI, from the project's root or under it:
//   node run.mjs [component … | all] [--demo] [--timeout S] [--wait S]   start them and their `needs`, in stages order,
//       each awaited on its url; stays in the foreground (Ctrl+C stops what it started), and prints one
//       `SELO_RUN {json}` line once every component answers. Exit 1 on error, 3 when the slot's demo is
//       held by another live run (with --wait S, retried every 5 s for S seconds first), or the fixed ports by another
//       checkout (never waited for). The services they need are started
//       first, detached; a service may be named alone.
//   node run.mjs --stop [component … | all] [--demo]   stop this root's run (or those components of it);
//       a service stops only when named. Exit 1 when one could not be stopped.
//   node run.mjs --status   the repository's slots and services as JSON, each with `live`.

import { execFileSync, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { connect } from "node:net";
import { createInterface } from "node:readline";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MANIFEST_FILE, readManifest, SLOT_STEP, stages } from "./manifest.mjs";
import { bootTime, chooseSlot, isAlive, isLive, normRoot, readServices, readSlots, seloDir, withLock, writeService, writeSlot } from "./slots.mjs";

export { MAX_SLOTS } from "./slots.mjs";

export const BUSY = 3;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

export const envName = (name) => `${name.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_URL`;

const answers = (port, host) =>
  new Promise((done) => {
    const s = connect({ port, host });
    s.setTimeout(500, () => (s.destroy(), done(false)));
    s.once("connect", () => (s.destroy(), done(true)));
    s.once("error", () => done(false));
  });
// Both stacks: on Windows a server may hold the port on ::1 only, and a listen test would not see it.
export const portFree = async (port) => !(await answers(port, "127.0.0.1")) && !(await answers(port, "::1"));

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

export const LOG_MAX = 2 * 1024 * 1024;
const logFile = (dir, ...parts) => normRoot(join(dir, "logs", ...parts));

// Appends lines to a fresh log: the previous one, or a full one, becomes {file}.1. Never throws: a log that
// cannot be written must not take the server down.
const openLog = (file) => {
  let fd = null;
  let size = 0;
  const rotate = () => {
    if (fd !== null) closeSync(fd);
    fd = null;
    try {
      renameSync(file, `${file}.1`);
    } catch {
      // no log yet, or a reader holds it: truncated below
    }
    fd = openSync(file, "w");
    size = 0;
  };
  const write = (line) => {
    try {
      const data = Buffer.from(`${line}\n`).subarray(0, LOG_MAX);
      if (fd === null || size + data.length > LOG_MAX) rotate();
      size += writeSync(fd, data);
    } catch {
      // said above
    }
  };
  try {
    mkdirSync(dirname(file), { recursive: true });
    rotate();
  } catch {
    // said above
  }
  return write;
};

const onLines = (child, fn) => {
  for (const stream of [child.stdout, child.stderr]) createInterface({ input: stream }).on("line", fn);
};
// After `exit`, the last lines are still in the pipes; a grandchild may hold them open for ever.
const drained = (child) => Promise.race([new Promise((r) => child.once("close", r)), sleep(500)]);

// Takes `gone` out of the record's components, each leaving its last exit in `exited`. One never spawned (its
// pid still its supervisor's) leaves none. `stoppedBy`: who asked for the stop, null when nobody did.
const retire = (rec, gone, stoppedBy, exitCode = "signal") => {
  for (const c of gone) {
    const { pid, supervisor, readyAt, ...entry } = c;
    if (pid === supervisor) continue;
    rec.exited = [...(rec.exited ?? []).filter((e) => e.name !== c.name || e.mode !== c.mode), { ...entry, exitedAt: now(), exitCode, asked: !!stoppedBy, ...(stoppedBy && { stoppedBy }) }];
  }
  rec.components = rec.components.filter((c) => !gone.includes(c));
};
// Dead with nobody left to record its exit: while its supervisor lives, the exit code is that one's to write.
const isStale = (c) => !isAlive(c.pid) && !isAlive(c.supervisor);

// What a run starts: the named components (all by default) and those they need, in stages order, each
// with a command for the mode, and the services named or needed. The demo needs every one of the components
// to have one; else the dev servers.
export const plan = (manifest, names, demo) => {
  const order = stages(manifest);
  const byName = new Map(order.map((c) => [c.name, c]));
  const wanted = names.length === 0 || names.includes("all") ? order.map((c) => c.name) : names;
  const serviceNames = manifest.services.map((s) => s.name);
  const known = [...byName.keys(), ...serviceNames];
  for (const n of wanted) if (!known.includes(n)) throw new Error(`Unknown component "${n}" (known: ${known.join(", ")})`);
  const needed = new Set();
  const add = (n) => {
    if (needed.has(n)) return;
    needed.add(n);
    byName.get(n).needs.forEach(add);
  };
  const components = wanted.filter((n) => byName.has(n));
  components.forEach(add);
  const services = manifest.services.filter((s) => wanted.includes(s.name) || [...needed].some((n) => byName.get(n).services.includes(s.name)));
  const runs = order.filter((c) => needed.has(c.name) && (c.commands.serve || c.commands.demo));
  const mode = demo && runs.every((c) => c.commands.demo) ? "demo" : "dev";
  const note = demo && mode === "dev" ? `no demo for ${runs.filter((c) => !c.commands.demo).map((c) => c.name).join(", ")}: the dev servers instead` : null;
  const units = runs
    .filter((c) => (mode === "demo" ? c.commands.demo : c.commands.serve))
    .map((c) => {
      const port = mode === "demo" ? c.demoPort : c.port;
      if (port == null) throw new Error(`Component "${c.name}" has no ${mode === "demo" ? "demo_port" : "port"}: add it to its component block (docs/manifest.md)`);
      return { name: c.name, path: c.path, needs: c.needs, command: mode === "demo" ? c.commands.demo : c.commands.serve, port };
    });
  if (units.length === 0 && components.length) throw new Error(`Nothing to run: no ${mode === "demo" ? "demo" : "serve"} command among ${wanted.join(", ")}`);
  return { mode, note, units, services, ports: Object.fromEntries(runs.map((c) => [c.name, mode === "demo" ? c.demoPort : c.port])) };
};

const urlOf = (port, slot) => `http://localhost:${port + SLOT_STEP * slot}`;

// The environment a component starts with: its port on the slot, the slot, its peers' urls.
export const envFor = (unit, slot, ports) => {
  const env = { PORT: String(unit.port + SLOT_STEP * slot), SELO_SLOT: String(slot) };
  for (const n of unit.needs) if (ports[n] != null) env[envName(n)] = urlOf(ports[n], slot);
  return env;
};

const answering = async (url) => {
  try {
    await fetch(url, { signal: AbortSignal.timeout(1000) });
    return true;
  } catch {
    return false;
  }
};

// ---------- services: one per repository, on their own port, outliving the run that starts them ----------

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

// A recorded service still up, whether its port answers or not: these records live long, so its pid must be proven
// its own before it is waited for or killed. A process that took the pid since started after the record.
const serviceUp = (rec) => {
  if (!isLive(rec)) return false;
  const started = processStart(rec.pid);
  if (Number.isNaN(started) && isAlive(rec.pid)) throw new Error(`Cannot tell whether pid ${rec.pid} is still ${rec.name}: nothing started or stopped (selo/services/${rec.name}.json)`);
  return started <= Date.parse(rec.startedAt) + 10000;
};
const findService = (dir, name) => readServices(dir).find((r) => r.name === name);

// Where a service runs: the project in the main checkout when it is there, so every worktree shares the same
// data and a worktree can be removed while the service lives; else this root.
const serviceCwd = (svc, root, dir) => {
  const prefix = execFileSync("git", ["rev-parse", "--show-prefix"], { cwd: root, encoding: "utf8" }).trim();
  const main = join(dir, "..", "..", prefix);
  const cwd = join(existsSync(join(main, MANIFEST_FILE)) && existsSync(join(main, svc.path)) ? main : root, svc.path);
  if (!existsSync(cwd)) throw new Error(`Service "${svc.name}": no folder ${cwd} (its path in ${MANIFEST_FILE})`);
  return cwd;
};

// The service's keeper (`keep`), detached through a process that exits at once: `taskkill /T` follows the parent
// pids, so a keeper still child of this run would die with it.
const launchKeeper = (job) => {
  const args = [fileURLToPath(import.meta.url), "--keep", JSON.stringify(job)];
  const script = `const c = require("node:child_process").spawn(process.execPath, ${JSON.stringify(args)}, { detached: true, stdio: "ignore", windowsHide: true }); c.unref(); console.log(c.pid ?? "")`;
  const pid = Number(execFileSync(process.execPath, ["-e", script], { cwd: job.cwd, encoding: "utf8", windowsHide: true }));
  if (!pid) throw new Error(`${job.name} could not be started`);
  return pid;
};

// The keeper, alone with its service once the run is gone: it caps the log and records when the service
// answers and how it exits. Its pid is the record's: the head of the service's process tree.
const keep = async ({ name, port, start, cwd, dir, log }) => {
  const write = openLog(log);
  const save = (fn) =>
    withLock(dir, async () => {
      const rec = findService(dir, name);
      if (rec?.pid === process.pid && rec.exitedAt == null) writeService(dir, { ...rec, ...fn() });
    }).catch((e) => write(`selo: ${e.message}`));
  const child = spawn(start, { cwd, shell: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  onLines(child, write);
  let exitCode = null;
  const exit = new Promise((done) => {
    child.once("exit", (code) => done((exitCode = code ?? "signal")));
    child.once("error", (e) => (write(e.message), done((exitCode = 1))));
  });
  while (exitCode === null && (await portFree(port))) await sleep(250);
  if (exitCode === null) await save(() => ({ readyAt: now() }));
  await exit;
  await drained(child);
  await save(() => ({ exitedAt: now(), exitCode, asked: false }));
  return 0;
};

// Starts a service unless it runs: recorded, or answering on its port, started outside selo. True: started here.
const startService = (svc, root, dir) =>
  withLock(dir, async () => {
    if (!(await portFree(svc.port)) || serviceUp(findService(dir, svc.name))) return false;
    const log = logFile(dir, "services", `${svc.name}.log`);
    const startedAt = now();
    const pid = launchKeeper({ ...svc, cwd: serviceCwd(svc, root, dir), dir, log });
    writeService(dir, { name: svc.name, port: svc.port, pid, boot: bootTime(), startedAt, readyAt: null, startedBy: startedBy(), log });
    return true;
  });

// Null once the service answers, else why it does not. It is left as it is: another run may wait for it too.
const awaitService = async (svc, dir, timeout) => {
  const until = Date.now() + timeout * 1000;
  while (await portFree(svc.port)) {
    const rec = findService(dir, svc.name);
    if (rec && !isLive(rec)) return `${svc.name} exited (${rec.exitCode ?? "signal"}) before answering on port ${svc.port}: see ${rec.log}`;
    if (Date.now() > until) return `${svc.name} did not answer on port ${svc.port} within ${timeout} s: see ${rec?.log}, stop it with --stop ${svc.name}`;
    await sleep(250);
  }
  return null;
};

const stopService = async (svc, dir) => {
  const result = await withLock(dir, async () => {
    const rec = findService(dir, svc.name);
    if (!serviceUp(rec)) return (await portFree(svc.port)) ? "not running" : "left running, it was not started by selo";
    // Written before the kill, so nothing that sees the exit comes first; taken back when the kill is refused.
    writeService(dir, { ...rec, exitedAt: now(), exitCode: "signal", asked: true, stoppedBy: startedBy() });
    if (killTree(rec.pid)) return "stopped";
    writeService(dir, rec);
    return `could not be stopped (pid ${rec.pid})`;
  });
  // Its port free again before the next start, which would take it for one started outside selo.
  for (let i = 0; result === "stopped" && i < 20 && !(await portFree(svc.port)); i++) await sleep(250);
  return result;
};

const parseArgs = (argv) => {
  const args = [...argv];
  const flag = (f) => (args.includes(f) ? (args.splice(args.indexOf(f), 1), true) : false);
  const at = args.indexOf("--timeout");
  const timeout = at < 0 ? 60 : Number(args.splice(at, 2)[1]);
  const w = args.indexOf("--wait");
  const wait = w < 0 ? 0 : Number(args.splice(w, 2)[1]);
  return { stop: flag("--stop"), status: flag("--status"), demo: flag("--demo"), timeout, wait, names: args };
};

const stop = async ({ root, dir, names, demo, out }) => {
  const stopped = await withLock(dir, async () => {
    const rec = readSlots(dir).find((r) => r.root === root && isLive(r));
    if (!rec) return null;
    const all = names.length === 0 || names.includes("all");
    // Components named: that mode only (dev without --demo), so a test's demo stop never hits the dev servers.
    const modeOk = (c) => (demo ? c.mode === "demo" : all || c.mode === "dev");
    retire(rec, rec.components.filter(isStale), null);
    const before = rec.components;
    // A dead one just crashed: its supervisor is recording it.
    const named = before.filter((c) => (all || names.includes(c.name)) && modeOk(c) && isAlive(c.pid));
    // One not spawned yet is stopped by killing its supervisor, which takes the others it holds along; those already
    // dead crashed, and their supervisor will not be there to record it.
    const siblings = before.filter((c) => !named.includes(c) && named.some((n) => n.pid === n.supervisor && n.pid === c.supervisor));
    const crashed = siblings.filter((c) => !isAlive(c.pid));
    // Only the components: a supervisor ends by itself with its last child, and one still starting has
    // entries that carry its own pid.
    // Written before the kill, as a service's; those whose kill is refused are put back.
    retire(rec, named, startedBy());
    writeSlot(dir, rec);
    let refused = named.filter((c) => !killTree(c.pid));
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
  });
  if (!stopped) out("Nothing running for this root.");
  else out(`Slot ${stopped.slot}: stopped ${stopped.hit.map((c) => `${c.name} (${c.mode})`).join(", ") || "nothing"}.`);
  for (const c of stopped?.refused ?? []) out(`${c.name} (${c.mode}) could not be stopped (pid ${c.pid}).`);
  return stopped?.refused.length ? 1 : 0;
};

export const main = async (argv, { cwd = process.cwd(), out = (l) => console.log(l) } = {}) => {
  if (argv[0] === "--keep") return keep(JSON.parse(argv[1]));
  const opts = parseArgs(argv);
  const manifest = readManifest(cwd);
  const root = normRoot(manifest.root);
  const dir = seloDir(manifest.root);
  if (opts.status) {
    const live = (recs) => recs.map((r) => ({ ...r, live: isLive(r) }));
    out(JSON.stringify(await withLock(dir, async () => ({ slots: live(readSlots(dir)), services: live(readServices(dir)) })), null, 2));
    return 0;
  }
  if (opts.stop) {
    const named = manifest.services.filter((s) => opts.names.includes(s.name));
    let code = 0;
    for (const s of named) {
      const result = await stopService(s, dir).catch((e) => `could not be stopped: ${e.message}`);
      out(`${s.name}: ${result}.`);
      if (result.startsWith("could not")) code = 1;
    }
    const names = opts.names.filter((n) => !named.some((s) => s.name === n));
    return named.length && !names.length ? code : (await stop({ root, dir, names, demo: opts.demo, out })) || code;
  }

  const { mode, note, units, services, ports } = plan(manifest, opts.names, opts.demo);
  if (note) out(note);
  const runServices = async () => {
    const done = [];
    for (const s of services) {
      const started = await startService(s, manifest.root, dir);
      const failure = await awaitService(s, dir, opts.timeout);
      if (failure) throw new Error(failure);
      out(`${s.name}  port ${s.port}${started ? "" : "  (already running)"}`);
      done.push({ name: s.name, port: s.port, started });
    }
    return done;
  };
  if (units.length === 0) {
    out(`SELO_RUN ${JSON.stringify({ slot: null, mode, root, components: [], services: await runServices() })}`);
    return 0;
  }
  const children = new Map(); // name → child process this run started
  let demoLock = null;

  // Claim: the slot, the demo lock, an entry per component to start (its pid ours until it is spawned).
  const tryClaim = () => withLock(dir, async () => {
    const records = readSlots(dir);
    const portsFree = async (n) => (await Promise.all(units.map((u) => portFree(u.port + SLOT_STEP * n)))).every(Boolean);
    const base = records.find((r) => r.slot === 0);
    if (manifest.fixedPorts && isLive(base) && base.root !== root) return { heldBy: base.root };
    const { slot, reused } = manifest.fixedPorts ? { slot: 0, reused: isLive(base) } : await chooseSlot({ records, root, portsFree });
    const last = records.find((r) => r.slot === slot);
    // This root's past exits stay on its slot; what an ended run left in `components` ended with it.
    if (last?.root === root) retire(last, reused ? last.components.filter(isStale) : last.components, null);
    const rec = reused ? last : { slot, root, pid: process.pid, boot: bootTime(), startedAt: now(), stoppedAt: null, components: [], exited: (last?.root === root && last.exited) || [] };
    const running = units.filter((u) => rec.components.some((c) => c.name === u.name && c.mode === mode && isAlive(c.pid)));
    const toStart = units.filter((u) => !running.includes(u));
    const starts = (e) => e.mode === mode && toStart.some((u) => u.name === e.name);
    rec.components = rec.components.filter((c) => !starts(c));
    rec.exited = (rec.exited ?? []).filter((e) => !starts(e));
    // The slot's demo serves one session at a time: busy while another live run holds it or runs it.
    if (mode === "demo") {
      const lock = join(dir, "slots", `${slot}.demo.lock`);
      const holder = existsSync(lock) ? Number(readFileSync(lock, "utf8")) : null;
      if (running.length || (holder && isAlive(holder))) return { busy: holder || rec.pid, slot };
      mkdirSync(join(dir, "slots"), { recursive: true });
      writeFileSync(lock, String(process.pid));
      demoLock = lock;
    }
    for (const u of toStart) {
      if (!(await portFree(u.port + SLOT_STEP * slot))) throw new Error(`Port ${u.port + SLOT_STEP * slot} of ${u.name} on slot ${slot} is taken by another process: stop it, or stop this run (--stop)`);
      const log = logFile(dir, String(slot), `${u.name}.${mode}.log`);
      rec.components.push({ name: u.name, mode, url: urlOf(u.port, slot), pid: process.pid, startedAt: now(), readyAt: null, supervisor: process.pid, startedBy: startedBy(), log });
    }
    writeSlot(dir, rec);
    return { slot, reused, rec, running, toStart };
  });
  // A busy claim writes nothing: it is tried again until --wait runs out.
  const waitUntil = Date.now() + (opts.wait || 0) * 1000;
  let claim = await tryClaim();
  if (claim.busy && Date.now() < waitUntil) out(`The demo of slot ${claim.slot} is held by another run: waiting up to ${opts.wait} s.`);
  while (claim.busy && Date.now() < waitUntil) {
    await sleep(Math.min(5000, Math.max(0, waitUntil - Date.now())));
    claim = await tryClaim();
  }
  if (claim.heldBy) {
    out(`The fixed ports are held by the run of ${claim.heldBy}: stop it there first (--stop).`);
    return BUSY;
  }
  if (claim.busy) {
    out(`The demo of slot ${claim.slot} is held by another run (pid ${claim.busy}): try again later.`);
    return BUSY;
  }
  const { slot, toStart } = claim;

  // One after the other: an exit is recorded before the end that follows it.
  let queue = Promise.resolve();
  const update = (fn) =>
    (queue = queue.catch(() => {}).then(() =>
      withLock(dir, async () => {
        const rec = readSlots(dir).find((r) => r.slot === slot && r.root === root);
        if (rec) {
          fn(rec);
          writeSlot(dir, rec);
        }
      }),
    ));

  let ending = false;
  let started = false; // every component answered: from then on, the run ends with its last child
  let settling = 0; // exits seen, not recorded yet
  const exits = new Map(); // pid → exit code, from the moment it is seen
  // Never resolves: whoever awaits it goes no further while the process ends. `stoppedBy`: who asked for it, if anybody.
  const end = async (code, stoppedBy = null) => {
    if (ending) return new Promise(() => {});
    ending = true;
    const refused = [...children.values()].map((c) => c.pid).filter((pid) => !killTree(pid)).filter((pid) => isAlive(pid)); // still running: they stay recorded
    await update((rec) => {
      for (const c of rec.components.filter((c) => c.supervisor === process.pid && !refused.includes(c.pid))) retire(rec, [c], exits.has(c.pid) ? null : stoppedBy, exits.get(c.pid));
      retire(rec, rec.components.filter(isStale), null);
      if (rec.components.length === 0) rec.stoppedAt = now();
    }).catch(() => {});
    if (demoLock) rmSync(demoLock, { force: true });
    process.exit(code);
  };
  // Before the first spawn: a Ctrl+C while a component starts still stops what was started.
  if (toStart.length) for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) process.on(signal, () => {
    // An exit seen and not recorded yet is taken for asked, a crash included: a Ctrl+C reaches the components too, often first.
    if (!ending) exits.clear();
    end(0, startedBy());
  });

  const startAll = async () => {
    const served = await runServices();
    for (const u of toStart) {
      if (ending) await end(1); // a Ctrl+C since: nothing spawned after the kill
      const child = spawn(u.command, {
        cwd: join(manifest.root, u.path),
        env: { ...process.env, ...envFor(u, slot, ports) },
        shell: true,
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32", // its own process group, killed whole
        windowsHide: true,
      });
      const startedAt = now();
      children.set(u.name, child);
      const log = openLog(logFile(dir, String(slot), `${u.name}.${mode}.log`));
      onLines(child, (l) => {
        log(l);
        out(`[${u.name}] ${l}`);
      });
      const mine = (rec) => rec.components.filter((c) => c.supervisor === process.pid && c.pid === child.pid);
      let exited = null; // its exit code, once recorded
      let stopper = null; // who stopped it, when a `--stop` did
      const onExit = async (code) => {
        children.delete(u.name); // at once: its pid may be reused, end() must not kill it
        if (ending) return;
        exits.set(child.pid, code);
        settling++;
        await drained(child);
        if (ending) return;
        // A `--stop` takes the component out of the record before it kills it: no entry left means the stop was asked.
        let asked = true;
        await update((rec) => {
          asked = mine(rec).length === 0;
          if (asked) stopper = rec.exited?.find((e) => e.name === u.name && e.mode === mode)?.stoppedBy ?? null;
          retire(rec, mine(rec), null, code);
        }).catch((e) => out(e.message));
        exited = code;
        out(asked ? `${u.name} stopped.` : `${u.name} stopped (exit ${code}).`);
        settling--;
        // Not all started: the wait below ends the run, as a failure.
        if (started && children.size === 0 && settling === 0) end(0);
      };
      child.once("exit", (code) => onExit(code ?? "signal"));
      child.once("error", (e) => {
        log(e.message);
        out(`[${u.name}] ${e.message}`);
        onExit(1); // not spawned: no `exit` comes
      });
      await update((rec) => {
        const entry = rec.components.find((c) => c.name === u.name && c.mode === mode && c.pid === process.pid);
        if (entry) Object.assign(entry, { pid: child.pid, startedAt });
      });
      const url = urlOf(u.port, slot);
      const until = Date.now() + opts.timeout * 1000;
      while (!(await answering(url))) {
        if (exited !== null || Date.now() > until) {
          out(exited !== null ? `${u.name} exited (${exited}) before answering on ${url}.` : `${u.name} did not answer on ${url} within ${opts.timeout} s.`);
          await end(1, stopper); // stopped before it answered: the ones it takes along were stopped by the same asker
        }
        await sleep(250);
      }
      if (exited !== null) await end(1, stopper); // it answered, then died
      await update((rec) => mine(rec).forEach((c) => (c.readyAt = now())));
    }
    started = true;
    if (toStart.length && children.size === 0) await end(1); // the last one died meanwhile
    return served;
  };
  // Past the claim, every failure goes through end(): no server left without its supervisor.
  const served = await startAll().catch(async (e) => {
    out(e.message);
    await end(1);
  });

  const components = units.map((u) => ({ name: u.name, mode, url: urlOf(u.port, slot), started: toStart.includes(u) }));
  for (const c of components) out(`${c.name}  ${c.url}${c.started ? "" : "  (already running)"}`);
  out(`SELO_RUN ${JSON.stringify({ slot, mode, root, components, services: served })}`);
  // Nothing started: the process ends here. Else its children keep it alive until they stop.
  return 0;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => code && process.exit(code),
    (e) => {
      process.stderr.write(`${e.message}\n`);
      process.exit(1);
    },
  );
}
