import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { quiet } from "../scripts/quiet.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "quiet.mjs");
const dir = mkdtempSync(join(tmpdir(), "quiet-"));

// runs quiet.mjs on a fixture script that prints `out` and exits with `code`
function run(out, code) {
  const fixture = join(dir, `f${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(fixture, `process.stdout.write(${JSON.stringify(out)}); process.exit(${code});`);
  return spawnSync(process.execPath, [script, process.execPath, fixture], { encoding: "utf8" });
}

test("a passing command: OK, exit 0, no body", () => {
  const r = run("building\ncompiled 12 files\n# tests 4\n# pass 4\n# fail 0\n", 0);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "OK · exit 0");
});

test("a failing command: FAILED, its exit code, its error lines kept, noise dropped", () => {
  const noise = Array.from({ length: 30 }, (_, i) => `ok ${i + 1} - step ${i + 1}`).join("\n");
  const r = run(`${noise}\nsrc/a.ts:3:7\nerror TS2322: type mismatch\n    at check\nnot ok 31 - saves a todo\n# fail 1\n`, 3);
  assert.equal(r.status, 3);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines[0], "FAILED · exit 3");
  assert.ok(lines.includes("error TS2322: type mismatch"));
  assert.ok(lines.includes("src/a.ts:3:7"), "the line before an error is kept");
  assert.ok(lines.includes("not ok 31 - saves a todo"));
  assert.ok(lines.includes("# fail 1"));
  assert.ok(!lines.includes("ok 5 - step 5"));
});

test("a failure with no matched line: its last lines", () => {
  const out = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n");
  const lines = quiet(out, 2).split("\n");
  assert.equal(lines[0], "FAILED · exit 2");
  assert.equal(lines.length, 21);
  assert.equal(lines[1], "line 31");
  assert.equal(lines.at(-1), "line 50");
});

test("a long output: capped", () => {
  const out = Array.from({ length: 200 }, (_, i) => `error ${i + 1}`).join("\n");
  const lines = quiet(out, 1).split("\n");
  assert.equal(lines.length, 62);
  assert.equal(lines.at(-1), "… 140 more lines");
});

test("a pass keeps its warnings", () => {
  assert.equal(quiet("built\nwarning: unused variable x\ndone", 0), "OK · exit 0\nbuilt\nwarning: unused variable x\ndone");
});

test("a long failing output keeps its summary after the cap", () => {
  const out = [...Array.from({ length: 100 }, (_, i) => `warning ${i + 1}`), "# fail 2"].join("\n");
  assert.equal(quiet(out, 1).split("\n").at(-1), "# fail 2");
});

test("a compound command: the stderr of each part is kept", () => {
  const ok = join(dir, "ok.mjs");
  const bad = join(dir, "bad.mjs");
  writeFileSync(ok, "console.log('built');");
  writeFileSync(bad, "console.error('error: boom'); process.exit(4);");
  const node = `"${process.execPath}"`;
  const r = spawnSync(process.execPath, [script, `${node} "${ok}" && ${node} "${bad}"`], { encoding: "utf8" });
  assert.equal(r.status, 4);
  assert.match(r.stdout, /error: boom/);
});

test("on Windows with SHELL set, the command runs in Git Bash: an env prefix and single quotes work", (t) => {
  const bash = process.platform === "win32" ? [process.env.SHELL, "C:/Program Files/Git/bin/bash.exe"].find((p) => p && existsSync(p)) : null;
  if (!bash) return t.skip("no Git Bash on win32");
  const r = spawnSync(process.execPath, [script, `FOO=bar node -e 'console.log("error: " + process.env.FOO); process.exit(3)'`], { encoding: "utf8", env: { ...process.env, SHELL: bash } });
  assert.equal(r.status, 3, r.stdout);
  assert.match(r.stdout, /error: bar/);
});

test("--timeout kills the command's whole tree: exit 124, said, its grandchild never writes", async () => {
  const late = join(dir, `late-${Date.now()}.txt`);
  const start = Date.now();
  // the shell runs node, which writes after 3 s: a kill of the shell alone would let it write
  const r = spawnSync(process.execPath, [script, "--timeout", "1", process.execPath, "-e", `setTimeout(() => require('fs').writeFileSync('${late.replace(/\\/g, "/")}', 'x'), 3000)`], { encoding: "utf8" });
  assert.equal(r.status, 124, r.stdout + r.stderr);
  assert.match(r.stdout, /timed out after 1 s/);
  assert.ok(Date.now() - start < 15000, "the wait ends with the timeout");
  await new Promise((done) => setTimeout(done, 4000));
  assert.ok(!existsSync(late), "the grandchild was killed");
  assert.equal(spawnSync(process.execPath, [script, "--timeout", "x", "node"], { encoding: "utf8" }).status, 2);
});

test("under Git Bash, arguments reach the command as given: no glob, tilde or brace expansion", (t) => {
  const bash = process.platform === "win32" ? [process.env.SHELL, "C:/Program Files/Git/bin/bash.exe"].find((p) => p && existsSync(p)) : null;
  if (!bash) return t.skip("no Git Bash on win32");
  const given = ["a*b", "~/x", "{1,2}", "q?[z]", "!h", "#c", "it's"];
  const r = spawnSync(process.execPath, [script, process.execPath, "-e", "console.log('error: ' + process.argv.slice(1).join('|'))", ...given], { encoding: "utf8", env: { ...process.env, SHELL: bash } });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`error: ${given.join("|").replace(/[*?[\]{}|]/g, "\\$&")}`));
});

test("git push is refused, git stash push is not", () => {
  for (const args of [["git", "push"], ["git", "-C", "x", "push", "origin"]]) {
    const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /refused/);
  }
  const r = spawnSync(process.execPath, [script, "git", "stash", "push", "--not-a-flag"], { encoding: "utf8" });
  assert.doesNotMatch(r.stderr, /refused/);
});
