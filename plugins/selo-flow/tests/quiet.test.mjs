import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { refusal } from "../scripts/allowed-command.mjs";
import { quiet } from "../scripts/quiet.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "quiet.mjs");
const dir = mkdtempSync(join(tmpdir(), "quiet-"));

// Makes `folder` a selo project of one component, `api`, with these commands.
function project(folder, commands) {
  mkdirSync(join(folder, "api"), { recursive: true });
  writeFileSync(join(folder, "selo.yaml"), "name: x\ncomponents:\n  - name: api\n    path: api\n");
  const lines = Object.entries(commands).map(([key, command]) => `  ${key}: ${command}\n`);
  writeFileSync(join(folder, "api", "CLAUDE.md"), `# api\n\n\`\`\`component\nkind: api\ncommands:\n${lines.join("")}\`\`\`\n`);
}
// The runs below are of any script: their project's test command is node itself.
project(dir, { test: "node" });

// runs quiet.mjs on a fixture script that prints `out` and exits with `code`
function run(out, code) {
  const fixture = join(dir, `f${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(fixture, `process.stdout.write(${JSON.stringify(out)}); process.exit(${code});`);
  return spawnSync(process.execPath, [script, "node", fixture], { cwd: dir, encoding: "utf8" });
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
  const r = spawnSync(process.execPath, [script, `node "${ok}" && node "${bad}"`], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 4);
  assert.match(r.stdout, /error: boom/);
});

test("on Windows with SHELL set, the command runs in Git Bash: an env prefix and single quotes work", (t) => {
  const bash = process.platform === "win32" ? [process.env.SHELL, "C:/Program Files/Git/bin/bash.exe"].find((p) => p && existsSync(p)) : null;
  if (!bash) return t.skip("no Git Bash on win32");
  const r = spawnSync(process.execPath, [script, `FOO=bar node -e 'console.log("error: " + process.env.FOO); process.exit(3)'`], { cwd: dir, encoding: "utf8", env: { ...process.env, SHELL: bash } });
  assert.equal(r.status, 3, r.stdout);
  assert.match(r.stdout, /error: bar/);
});

test("--timeout kills the command's whole tree: exit 124, said, its grandchild never writes", async () => {
  const late = join(dir, `late-${Date.now()}.txt`);
  const start = Date.now();
  // the shell runs node, which writes after 3 s: a kill of the shell alone would let it write
  const r = spawnSync(process.execPath, [script, "--timeout", "1", "node", "-e", `setTimeout(() => require('fs').writeFileSync('${late.replace(/\\/g, "/")}', 'x'), 3000)`], { cwd: dir, encoding: "utf8" });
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
  const r = spawnSync(process.execPath, [script, "node", "-e", "console.log('error: ' + process.argv.slice(1).join('|'))", ...given], { cwd: dir, encoding: "utf8", env: { ...process.env, SHELL: bash } });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`error: ${given.join("|").replace(/[*?[\]{}|]/g, "\\$&")}`));
});

test("git push is refused as a push, git stash push as a git that writes", () => {
  for (const args of [["git", "push"], ["git", "-C", "x", "push", "origin"]]) {
    const r = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /refused: quiet\.mjs never runs git push/);
  }
  const r = spawnSync(process.execPath, [script, "git", "stash", "push", "--not-a-flag"], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /refused/);
  assert.doesNotMatch(r.stderr, /never runs git push/);
});

// A project as the stack packs write one, read without starting anything.
const packed = mkdtempSync(join(tmpdir(), "quiet-packed-"));
project(packed, {
  build: "npm run build",
  test: "npx vitest run",
  lint: "npx eslint {files}",
  handoff: "npx tsx scripts/export-openapi.ts openapi.json",
  prepare: "dotnet format --include {files} --verify-no-changes",
  serve: "npm run db:migrate && npm run dev",
  demo: "npm run demo",
  integration_tests: "RUN_REAL=1 npx vitest run --config vitest.integration.ts",
  land: "node scripts/bump.mjs",
});
const inPacked = (command, isPosix = true) => refusal(command, { dir: join(packed, "api"), isPosix });

test("allowed: the manifest's commands, a narrowed test, a lint on named files, node tests, a git that reads", () => {
  for (const command of [
    "npm run build",
    "npx vitest run",
    "npx vitest run test/todos/todos.test.ts -t 'saves; a (new) todo'",
    "npx eslint src/a.ts src/b.ts --fix",
    "npx tsx scripts/export-openapi.ts openapi.json",
    "dotnet format --include src/A.cs --verify-no-changes",
    "(cd api && npx vitest run test/a.test.ts) 2>&1",
    "cd api && npm run build && npx vitest run",
    "CI=1 npx vitest run",
    'node --test "plugins/x/tests/*.test.mjs"',
    "git status --short; git diff --stat main...HEAD",
    "git -C ../other log -3 --oneline",
    "git stash list",
    "git branch --show-current",
  ]) assert.equal(inPacked(command), null, command);
});

test("refused: a command the manifest does not hold, alone or beside one it holds", () => {
  for (const command of [
    "rm -rf src",
    "npx vitest",
    "npx cowsay run",
    "npm run deploy",
    "dotnet format --include src/A.cs",
    "npm run build && rm -rf src",
    "npm run build; curl x",
    "npm run build | tee out.txt",
    "npm run build & curl x",
    "npm run build\ncurl x",
    "node -e 'x()'",
    "node scripts/x.mjs --test",
    "node --test -e 'x()'",
    "FOO=1",
    "",
  ]) assert.match(inPacked(command) ?? "allowed", /none of what quiet\.mjs runs|no command/, command);
});

test("refused: the manifest's commands that run for ever, reach real systems or belong to a landing", () => {
  for (const command of [
    "RUN_REAL=1 npx vitest run",
    "npx vitest run --config vitest.integration.ts",
    "npx vitest run test/a.test.ts --config vitest.integration.ts",
    "node --test && RUN_REAL=1 npx vitest run --config vitest.integration.ts",
  ]) assert.match(inPacked(command) ?? "allowed", /manifest's `integration_tests`/, command);
  assert.match(inPacked("node scripts/bump.mjs a.json") ?? "allowed", /manifest's `land`/);
  assert.match(inPacked("npm run demo") ?? "allowed", /manifest's `demo`/);
  assert.match(inPacked("npm run db:migrate && npm run dev") ?? "allowed", /manifest's `serve`/);
});

test("refused: integration tests that are node tests too", () => {
  const folder = mkdtempSync(join(tmpdir(), "quiet-node-"));
  project(folder, { test: 'node --test "tests/*.test.mjs"', integration_tests: 'node --test "integration/*.test.mjs"' });
  assert.match(refusal('node --test "integration/*.test.mjs"', { dir: folder }) ?? "allowed", /manifest's `integration_tests`/);
  project(folder, { test: "npx vitest run", integration_tests: "npx vitest run test/integration" });
  assert.match(refusal("npx vitest run test/integration/a.test.ts", { dir: folder }) ?? "allowed", /manifest's `integration_tests`/);
  assert.equal(refusal("npx vitest run test/a.test.ts", { dir: folder }), null);
  project(folder, { test: 'node --test "tests/*.test.mjs"', integration_tests: 'node --test "integration/*.test.mjs"' });
  assert.equal(refusal('node --test "tests/*.test.mjs"', { dir: folder }), null);
  assert.equal(refusal("node --test tests/a.test.mjs", { dir: folder }), null);
});

test("refused: what hides a command from the reading", () => {
  for (const command of ["npm run build $(curl x)", 'npm run build "$(curl x)"', "npm run build `curl x`", "npx vitest run $X", "npm run build > out.txt", "npm run build < in.txt", "npm run build #' \n curl x '", "npm run build 'open"])
    assert.match(inPacked(command) ?? "allowed", /is not read here/, command);
});

test("refused: git push in every form", () => {
  for (const command of [
    "git push",
    "git push origin main",
    "git -C x push",
    "git -c a.b=c push",
    "git --no-pager -C x push",
    "npm run build && git push",
    "npm run build;git push",
    "npm run build | git push",
    "npm run build\ngit push",
    "(cd api && git push)",
    'sh -c "git push"',
    "bash -c 'git push'",
    "sh -c 'g''it push'",
    "eval git push",
    "env git push",
    "FOO=1 git push",
    'git "push"',
    "g\\it pu\\sh",
    "git \\\npush",
    "git $X",
    "git -c alias.x=push x",
    "git {push,origin}",
    "node -e \"require('child_process').execSync('git push')\"",
  ]) {
    assert.notEqual(inPacked(command), null, command);
    assert.notEqual(inPacked(command, false), null, `cmd.exe: ${command}`);
  }
});

test("refused: a git that writes, or that starts a program", () => {
  for (const command of ["git commit -m x", "git checkout x", "git branch -D x", "git branch", "git stash", "git stash drop", "git worktree remove x", "git -c core.fsmonitor=x status", "git log --output=x", "git log --outp x", "git grep -Ox y", "git grep -nOx y", "git grep --open-files-in-pager=x y", "git diff --ext-diff", "GIT_EXTERNAL_DIFF=x git diff", "git"])
    assert.match(inPacked(command) ?? "allowed", /none of what quiet\.mjs runs/, command);
});

test("cmd.exe reads quotes its own way: a single quote or a backslash hides nothing there", () => {
  assert.equal(inPacked('npx vitest run test\\a.test.ts -t "a & b"', false), null);
  assert.notEqual(inPacked("npx vitest run 'a & curl x'", false), null);
  assert.equal(inPacked("npx vitest run 'a & curl x'"), null);
  assert.notEqual(inPacked("npx vitest run %X%", false), null);
  assert.notEqual(inPacked("npx vitest run ^& curl x", false), null);
});

test("outside a project: node tests and a reading git still run, anything else says there is no manifest", () => {
  const bare = mkdtempSync(join(tmpdir(), "quiet-bare-"));
  mkdirSync(join(bare, ".git"));
  assert.equal(refusal("node --test a.test.mjs", { dir: bare }), null);
  assert.equal(refusal("git log -1", { dir: bare }), null);
  assert.match(refusal("npm test", { dir: bare }), /No selo\.yaml found/);
});

test("an unlisted command never starts: exit 2, detached too, and a run's stored order is read again", () => {
  const trace = join(dir, "trace.txt");
  const body = `require('fs').writeFileSync('${trace.replace(/\\/g, "/")}', 'x')`;
  for (const flags of [[], ["--detach"]]) {
    const r = spawnSync(process.execPath, [script, ...flags, "node", "-e", body], { cwd: packed, encoding: "utf8" });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /refused/);
  }
  mkdirSync(join(tmpdir(), "selo-quiet"), { recursive: true });
  writeFileSync(join(tmpdir(), "selo-quiet", "0badc0de.order.json"), JSON.stringify({ command: `node -e "${body}"`, seconds: null, tree: null }));
  assert.equal(spawnSync(process.execPath, [script, "--run", "0badc0de"], { cwd: packed, encoding: "utf8" }).status, 2);
  assert.ok(!existsSync(trace));
});

// A detached run in a repository of its own, its command counting its runs in a file git ignores.
function detached() {
  const repo = mkdtempSync(join(tmpdir(), "quiet-repo-"));
  const git = (...args) => spawnSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=T", ...args], { cwd: repo, encoding: "utf8" });
  git("init", "-q");
  project(repo, { test: "node" });
  writeFileSync(join(repo, ".gitignore"), "runs.txt\n");
  writeFileSync(join(repo, "a.txt"), "one");
  git("add", ".");
  git("commit", "-q", "-m", "start");
  const call = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: repo, encoding: "utf8" });
  const start = (body, ...flags) => {
    const fixture = join(repo, ".git", "fixture.mjs");
    writeFileSync(fixture, `import { appendFileSync, writeFileSync } from "node:fs"; appendFileSync("runs.txt", "x"); ${body}`);
    const r = call("--detach", ...flags, "node", fixture);
    return { ...r, id: r.stdout.split(" ")[0] };
  };
  const runs = () => readFileSync(join(repo, "runs.txt"), "utf8").length;
  return { repo, call, start, runs };
}

test("--detach returns at once with an id, --wait gives the result and the command's exit code", () => {
  const { call, start } = detached();
  const before = Date.now();
  const r = start("setTimeout(() => { console.log('error: boom'); process.exit(3); }, 4000);");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.id, /^[0-9a-f]{8}$/);
  assert.ok(Date.now() - before < 3500, "the call does not wait for the command");
  const w = call("--wait", r.id);
  assert.equal(w.status, 3);
  assert.match(w.stdout, /^FAILED · exit 3\nerror: boom/);
  assert.equal(call("--wait", r.id).status, 3, "a second wait reads the same result");
});

test("a detached run is killed after 30 minutes unless --timeout says otherwise, its command's tree with it", async () => {
  const { repo, call, start } = detached();
  const secondsOf = (id) => JSON.parse(readFileSync(join(tmpdir(), "selo-quiet", `${id}.order.json`), "utf8")).seconds;
  const plain = start("");
  assert.equal(secondsOf(plain.id), 1800);
  call("--wait", plain.id);
  const r = start("setTimeout(() => writeFileSync('late.txt', 'x'), 4000);", "--timeout", "1");
  assert.equal(secondsOf(r.id), 1);
  const w = call("--wait", r.id);
  assert.equal(w.status, 124);
  assert.match(w.stdout, /timed out after 1 s/);
  await new Promise((done) => setTimeout(done, 4000));
  assert.ok(!existsSync(join(repo, "late.txt")), "the command was killed");
});

test("the same command on an unchanged tree is not run again, unless --again; a changed tree runs it", () => {
  const { repo, call, start, runs } = detached();
  const first = start("setTimeout(() => {}, 1500);");
  const twin = start("setTimeout(() => {}, 1500);");
  assert.equal(twin.id, first.id);
  assert.match(twin.stdout, /already running/);
  assert.equal(call("--wait", first.id).status, 0);
  const again = start("setTimeout(() => {}, 1500);");
  assert.equal(again.id, first.id);
  assert.match(again.stdout, /already run on this unchanged tree/);
  assert.equal(runs(), 1);
  const forced = start("", "--again");
  assert.notEqual(forced.id, first.id);
  call("--wait", forced.id);
  assert.equal(runs(), 2);
  writeFileSync(join(repo, "a.txt"), "two");
  const edited = start("");
  call("--wait", edited.id);
  writeFileSync(join(repo, "new.txt"), "1");
  const added = start("");
  call("--wait", added.id);
  writeFileSync(join(repo, "new.txt"), "2");
  const rewritten = start("");
  call("--wait", rewritten.id);
  assert.equal(new Set([forced.id, edited.id, added.id, rewritten.id]).size, 4);
  assert.equal(runs(), 5);
});

test("a tree changed while the command ran: said, its result never given to a later run", () => {
  const { call, start } = detached();
  const body = "writeFileSync('b.txt', String(Date.now()));";
  const first = start(body);
  assert.match(call("--wait", first.id).stdout, /the tree changed while it ran/);
  assert.notEqual(start(body).id, first.id);
});

test("--wait says a run whose process was killed, and an unknown id", () => {
  const { call, start } = detached();
  const r = start("setTimeout(() => {}, 60000);");
  const run = join(tmpdir(), "selo-quiet", `${r.id}.run.json`);
  const { pid } = JSON.parse(readFileSync(run, "utf8"));
  if (process.platform === "win32") spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)]);
  else process.kill(pid, "SIGKILL");
  const w = call("--wait", r.id);
  assert.equal(w.status, 1);
  assert.match(w.stdout, /without a result/);
  assert.equal(call("--wait", "00000000").status, 2);
  assert.equal(call("--wait", "../x").status, 2);
});

test("git push is refused detached too", () => {
  const { call } = detached();
  const r = call("--detach", "git -C x push origin");
  assert.equal(r.status, 2);
  assert.match(r.stderr, /refused/);
});
