// Runs a command and prints only what an agent needs: OK or FAILED, the exit code, and the summary
// and error lines of its output (one line of context each side), capped; a failure with no such
// line prints its last lines. For a session without the Agent tool, in place of `runner`.
// Usage: node quiet.mjs [--timeout {seconds}] {command…} (one argument: a command string; several: joined, each
// quoted when it holds a space). Exits with the command's code, 124 when the timeout killed it (its whole process
// tree). On Windows the command runs in the shell SHELL names (Git Bash) when that file exists, else in cmd.exe.
//   node quiet.mjs --detach [--again] [--timeout {seconds}] {command…}   starts it on its own, prints its id, returns
//   node quiet.mjs --wait {id}   prints its result and exits with its code; still running after WAIT_SECONDS: exit 75
// For a command longer than a shell call may last (a full suite), waited for without a sleep loop. The same command
// detached again in the same folder on an unchanged git tree (HEAD, diff, untracked files) gets the run it already
// had, said so; `--again` forces a new one. A detached run is killed after DETACHED_SECONDS unless `--timeout` says otherwise.
// It runs the manifest's build, test, lint, prepare and handoff, node tests and a git that only reads, and refuses the rest,
// exit 2 (allowed-command.mjs).
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { refusal } from "./allowed-command.mjs";

const MATCH = /error|fail|warn|not ok|×|✗|✖/i;
const SUMMARY = /^\s*[#ℹ]\s*(tests|suites|pass|fail|cancelled|skipped|todo)\b|^\s*(tests?|test suites?):|\b\d+\s+(tests?|passed|passing|failed|failing|errors?|warnings?)\b/i;
const PASSED = /^\s*(ok \d|✓|✔|√|PASS\b)/; // a passing test's name may hold "error": noise
const CAP = 60;
const TAIL = 20;
const WAIT_SECONDS = 110; // under the 120 s a shell call lasts by default
const STILL_RUNNING = 75;
const DETACHED_SECONDS = 1800; // a hung run would be joined for ever by whoever detaches its command again
const KEPT_MS = 2 * 24 * 3600 * 1000;
const RUNS = join(tmpdir(), "selo-quiet");
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

export function quiet(output, code) {
  const lines = output.replace(ANSI, "").split(/\r?\n/).map((l) => l.trimEnd());
  while (lines.length && !lines.at(-1)) lines.pop();
  const head = code === 0 ? "OK · exit 0" : `FAILED · exit ${code}`;
  const keep = new Set();
  lines.forEach((l, i) => {
    if (SUMMARY.test(l)) keep.add(i);
    else if (MATCH.test(l) && !PASSED.test(l)) [i - 1, i, i + 1].forEach((j) => j >= 0 && j < lines.length && lines[j] && keep.add(j));
  });
  let body = [...keep].sort((a, b) => a - b).map((i) => lines[i]);
  if (code === 0 && body.every((l) => SUMMARY.test(l))) body = []; // a pass: only its warnings matter
  if (code !== 0 && !body.some((l) => MATCH.test(l) && !SUMMARY.test(l))) body = lines.slice(-TAIL);
  if (body.length > CAP) body = [...body.slice(0, CAP), `… ${body.length - CAP} more lines`, ...body.slice(CAP).filter((l) => SUMMARY.test(l))];
  return [head, ...body].join("\n");
}

// Runs the command to its end: its code and what an agent needs of its output.
export async function run(command, seconds, cwd = process.cwd()) {
  const win = process.platform === "win32";
  // Its own process group off Windows, so the timeout kills the whole tree, not the shell alone.
  const child = spawn(`(${command}) 2>&1`, { cwd, shell: bash ?? true, detached: !win, windowsHide: true });
  let output = "";
  for (const s of [child.stdout, child.stderr]) s.setEncoding("utf8").on("data", (d) => (output += d));
  let timedOut = false;
  let timer;
  const code = await new Promise((done) => {
    child.on("error", (e) => {
      output = String(e.message);
      done(1);
    });
    child.on("close", (c) => done(timedOut ? 124 : (c ?? 1)));
    if (seconds)
      timer = setTimeout(() => {
        timedOut = true;
        if (win) spawnSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore" });
        else
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            // already gone
          }
        setTimeout(() => done(124), 2000).unref(); // a pipe some survivor holds never blocks the exit
      }, seconds * 1000).unref();
  });
  clearTimeout(timer); // a caller that lives on never kills a pid used again
  if (timedOut) output += `\nerror: timed out after ${seconds} s`;
  return { code, text: quiet(output, code) };
}

// What the command would read: HEAD, the diff and the untracked files' contents. null outside git: never the same tree.
function treeOf() {
  const git = (cwd, ...args) => {
    const r = spawnSync("git", args, { cwd, windowsHide: true, maxBuffer: 1024 * 1024 * 1024 });
    return r.status === 0 ? r.stdout : null;
  };
  const top = git(process.cwd(), "rev-parse", "--show-toplevel")?.toString().trim();
  if (!top) return null;
  const parts = [git(top, "rev-parse", "HEAD"), git(top, "diff", "HEAD", "--binary", "--no-ext-diff"), git(top, "ls-files", "-o", "--exclude-standard", "-z")];
  if (parts.includes(null)) return null;
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part).update("\0");
  for (const file of parts[2].toString().split("\0").filter(Boolean)) {
    try {
      hash.update(readFileSync(join(top, file)));
    } catch {
      // gone since, or a nested repository's folder: its name alone counts
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

const fileOf = (id, kind) => join(RUNS, `${id}.${kind}.json`);
const read = (id, kind) => {
  try {
    return JSON.parse(readFileSync(fileOf(id, kind), "utf8"));
  } catch {
    return null;
  }
};
// Whole or absent for whoever reads it meanwhile.
const save = (id, kind, value) => {
  writeFileSync(`${fileOf(id, kind)}.tmp`, JSON.stringify(value));
  renameSync(`${fileOf(id, kind)}.tmp`, fileOf(id, kind));
};
const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};
const elapsed = (from, to = Date.now()) => `${Math.round((to - from) / 1000)} s`;

function detach(command, seconds, isAgain) {
  mkdirSync(RUNS, { recursive: true });
  for (const name of readdirSync(RUNS))
    try {
      if (Date.now() - statSync(join(RUNS, name)).mtimeMs > KEPT_MS) rmSync(join(RUNS, name), { force: true });
    } catch {
      // another session removed it first
    }
  const tree = treeOf();
  const stamp = tree && createHash("sha256").update(JSON.stringify([command, seconds, process.cwd(), tree])).digest("hex");
  if (stamp && !isAgain) {
    const known = readdirSync(RUNS)
      .filter((name) => name.endsWith(".run.json"))
      .map((name) => ({ id: name.slice(0, -".run.json".length), run: read(name.slice(0, -".run.json".length), "run") }))
      .filter(({ run }) => run?.stamp === stamp)
      .sort((a, b) => b.run.startedAt - a.run.startedAt);
    for (const { id, run } of known) {
      const result = read(id, "result");
      if (result ? result.isSameTree : isAlive(run.pid)) return { id, note: result ? "already run on this unchanged tree, not run again (--again forces)" : "already running on this unchanged tree" };
    }
  }
  const id = randomBytes(4).toString("hex");
  save(id, "order", { command, seconds, tree });
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--run", id], { detached: true, stdio: "ignore", windowsHide: true });
  child.unref();
  save(id, "run", { stamp, pid: child.pid, startedAt: Date.now() });
  return { id, note: "started" };
}

async function wait(id) {
  const started = read(id, "run");
  if (!started) return { code: 2, text: `FAILED · no run ${id}` };
  const until = Date.now() + WAIT_SECONDS * 1000;
  for (;;) {
    const wasAlive = isAlive(started.pid); // read before the result: a run ending in between has written it
    const result = read(id, "result");
    if (result) {
      const note = result.isSameTree || !started.stamp ? "" : "\nthe tree changed while it ran: its result is of neither state";
      return { code: result.code, text: `${result.text}\nran ${elapsed(started.startedAt, result.endedAt)}, ended ${elapsed(result.endedAt)} ago${note}` };
    }
    if (!wasAlive) return { code: 1, text: "FAILED · its process ended without a result (killed?): run it again" };
    if (Date.now() >= until) return { code: STILL_RUNNING, text: `RUNNING · still running after ${elapsed(started.startedAt)}: node quiet.mjs --wait ${id}` };
    await new Promise((done) => setTimeout(done, 250));
  }
}

// Git Bash on Windows: cmd.exe knows neither `FOO=1 cmd` nor single quotes.
const bash = process.platform === "win32" && process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : null;

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args = process.argv.slice(2);
  const usage = () => {
    console.error("usage: node quiet.mjs [--detach [--again]] [--timeout {seconds}] {command…} | --wait {id}");
    process.exit(2);
  };
  const end = ({ code, text }) => {
    console.log(text);
    process.exit(code);
  };
  if (args[0] === "--wait" || args[0] === "--run") {
    if (args.length !== 2 || !/^[0-9a-f]{8}$/.test(args[1])) usage();
    if (args[0] === "--wait") end(await wait(args[1]));
    // --run: the detached process itself, never called by hand
    const order = read(args[1], "order");
    if (!order) usage();
    refuseUnlisted(order.command);
    const result = await run(order.command, order.seconds);
    save(args[1], "result", { ...result, endedAt: Date.now(), isSameTree: order.tree !== null && treeOf() === order.tree });
    process.exit(0);
  }
  const flags = new Set();
  let seconds = null;
  while (["--detach", "--again", "--timeout"].includes(args[0])) {
    if (args[0] === "--timeout") {
      seconds = Number(args[1]);
      if (!(seconds > 0)) usage();
      args = args.slice(1);
    } else flags.add(args[0]);
    args = args.slice(1);
  }
  if (!args.length || (flags.has("--again") && !flags.has("--detach"))) usage();
  // shortcut: under cmd.exe an argument holding a double quote is passed as is; give such a command as one string
  // Under bash every argument but a plain word is single-quoted: no glob, tilde or brace expansion (`FOO=1` stays a word).
  const quote = (a) => (bash ? (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`) : /[\s&|<>^()$`;'\\]/.test(a) ? `"${a}"` : a);
  const command = args.length === 1 ? args[0] : args.map(quote).join(" ");
  refuseUnlisted(command);
  if (!flags.has("--detach")) end(await run(command, seconds));
  const { id, note } = detach(command, seconds ?? DETACHED_SECONDS, flags.has("--again"));
  console.log(`${id} · ${note}\nresult: node quiet.mjs --wait ${id}`);
}

// the wrapper must never become a way around a session's permissions, which let it through with any command
function refuseUnlisted(command) {
  const reason = refusal(command, { isPosix: process.platform !== "win32" || bash !== null });
  if (!reason) return;
  console.error(`FAILED · refused: ${reason}`);
  process.exit(2);
}
