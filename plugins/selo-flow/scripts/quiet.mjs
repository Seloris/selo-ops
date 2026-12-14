// Runs a command and prints only what an agent needs: OK or FAILED, the exit code, and the summary
// and error lines of its output (one line of context each side), capped; a failure with no such
// line prints its last lines. For a session without the Agent tool, in place of `runner`.
// Usage: node quiet.mjs [--timeout {seconds}] {command…} (one argument: a command string; several: joined, each
// quoted when it holds a space). Exits with the command's code, 124 when the timeout killed it (its whole process
// tree). On Windows the command runs in the shell SHELL names (Git Bash) when that file exists, else in cmd.exe.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MATCH = /error|fail|warn|not ok|×|✗|✖/i;
const SUMMARY = /^\s*[#ℹ]\s*(tests|suites|pass|fail|cancelled|skipped|todo)\b|^\s*(tests?|test suites?):|\b\d+\s+(tests?|passed|passing|failed|failing|errors?|warnings?)\b/i;
const PASSED = /^\s*(ok \d|✓|✔|√|PASS\b)/; // a passing test's name may hold "error": noise
const CAP = 60;
const TAIL = 20;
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let args = process.argv.slice(2);
  const seconds = args[0] === "--timeout" ? Number(args[1]) : null;
  if (seconds !== null) args = args.slice(2);
  if (!args.length || (seconds !== null && !(seconds > 0))) {
    console.error("usage: node quiet.mjs [--timeout {seconds}] {command…}");
    process.exit(2);
  }
  // Git Bash on Windows: cmd.exe knows neither `FOO=1 cmd` nor single quotes.
  const bash = process.platform === "win32" && process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : null;
  // shortcut: under cmd.exe an argument holding a double quote is passed as is; give such a command as one string
  // Under bash every argument but a plain word is single-quoted: no glob, tilde or brace expansion (`FOO=1` stays a word).
  const quote = (a) => (bash ? (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`) : /[\s&|<>^()$`;'\\]/.test(a) ? `"${a}"` : a);
  const command = args.length === 1 ? args[0] : args.map(quote).join(" ");
  // the wrapper must never become a way around the push denial of a session's allowlist
  if (/\bgit\b(\s+-\S+(\s+[^-\s]\S*)?)*\s+push\b/.test(command)) {
    console.error("FAILED · refused: quiet.mjs never runs git push");
    process.exit(2);
  }
  const win = process.platform === "win32";
  // Its own process group off Windows, so the timeout kills the whole tree, not the shell alone.
  const child = spawn(`(${command}) 2>&1`, { shell: bash ?? true, detached: !win, windowsHide: true });
  let output = "";
  for (const s of [child.stdout, child.stderr]) s.setEncoding("utf8").on("data", (d) => (output += d));
  let timedOut = false;
  const code = await new Promise((done) => {
    child.on("error", (e) => {
      output = String(e.message);
      done(1);
    });
    child.on("close", (c) => done(timedOut ? 124 : (c ?? 1)));
    if (seconds)
      setTimeout(() => {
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
  if (timedOut) output += `\nerror: timed out after ${seconds} s`;
  console.log(quiet(output, code));
  process.exit(code);
}
