import "./long-temp.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { isLandingRequest, worktreeMove } from "../scripts/commit-hook.mjs";

const hook = fileURLToPath(new URL("../scripts/commit-hook.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "selo-move-")).replace(/\\/g, "/");
const worktree = `${root}/.claude/worktrees/tags`;
mkdirSync(`${worktree}/api`, { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));

// A transcript as Claude Code writes it: its own lines, then the request, then the turn.
const transcript = (name, request) => {
  const file = join(root, `${name}.jsonl`);
  const rows = [
    { type: "queue-operation" },
    { type: "user", isMeta: true, message: { role: "user", content: "caveat about /selo-flow:pilot land" } },
    { type: "user", message: { role: "user", content: request } },
    { type: "user", message: { role: "user", content: "a later message" } },
  ];
  writeFileSync(file, rows.map((r) => JSON.stringify(r)).join("\n"));
  return file;
};
const LAUNCHED = "Land the worktree tags on the base branch: when the project has scripts/land.mjs, run node scripts/land.mjs before first. Then run /selo-flow:pilot land tags --yes with the Skill tool.";
const landing = transcript("landing", LAUNCHED);
const run = (command, event = {}) => {
  const out = spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: root, tool_name: "Bash", transcript_path: landing, tool_input: { command }, ...event }), encoding: "utf8" });
  assert.equal(out.stderr, "");
  return out.stdout === "" ? null : JSON.parse(out.stdout).hookSpecificOutput;
};

test("a landing session is refused a move into a worktree, the right form named", () => {
  for (const command of [
    // The three of 2026-12-22.
    `cd ${worktree} && sed -i 's/a, //; s/ b()//' api/a.ts && grep -rn "x" api`,
    `cd ${worktree} && (cd web && npx vitest run 2>&1 | tail -30); (cd api && npx vitest run); git status`,
    `cd ${worktree}; git show --cc --format=%h HEAD -- api/a.ts | head`,
  ]) {
    const out = run(command);
    assert.equal(out?.permissionDecision, "deny", command);
    assert.ok(out.permissionDecisionReason.includes(`quiet.mjs "cd ${worktree}/{component path} && {command}"`), out.permissionDecisionReason);
    assert.ok(out.permissionDecisionReason.includes(`(cd ${worktree}/{component path} && {command})`), out.permissionDecisionReason);
    assert.ok(out.permissionDecisionReason.includes(`git -C ${worktree} …`));
  }
});

test("PowerShell's moves are refused too, its parentheses isolating nothing", () => {
  for (const command of [`Set-Location "${worktree}"; npm test`, `Set-Location -Path .claude\\worktrees\\tags`, `(cd ${worktree}; npm test)`]) {
    const out = run(command, { tool_name: "PowerShell" });
    assert.equal(out?.permissionDecision, "deny", command);
    assert.match(out.permissionDecisionReason, /with the Bash tool/);
  }
});

test("the forms the rules give pass", () => {
  for (const event of [{}, { tool_name: "PowerShell" }]) assert.equal(run(`node C:/x/scripts/quiet.mjs "cd ${worktree}/api && npx vitest run"`, event), null);
  for (const command of [`(cd ${worktree}/api && npx vitest run)`, `git -C ${worktree} status`, `cd ${root} && git log -1`, `node x.mjs resync tags; W=.claude/worktrees/tags; git -C $W diff`]) assert.equal(run(command), null, command);
});

test("a session that is no landing is never touched, nor a landing's subagent", () => {
  const command = `cd ${worktree} && npm test`;
  assert.equal(run(command, { transcript_path: transcript("work", "/selo-flow:pilot Add tags --worktree") }), null);
  assert.equal(run(command, { transcript_path: transcript("agent", `Agent dev\n\nInstructions: never run /selo-flow:pilot land yourself.`) }), null);
  assert.equal(run(command, { transcript_path: join(root, "absent.jsonl") }), null);
  assert.equal(run(command, { transcript_path: undefined }), null);
  assert.equal(run(command, { agent_id: "a1" }), null);
});

test("a landing request is the command, typed or launched, or Selo Ops' own words", () => {
  const tags = (args) => `<command-message>selo-flow:pilot</command-message>\n<command-name>/selo-flow:pilot</command-name>\n<command-args>${args}</command-args>`;
  for (const text of [LAUNCHED, LAUNCHED.replace("the worktree tags", "the release train tags +1: the worktrees tags, sizes"), "/selo-flow:pilot land tags", tags("land tags --yes")]) assert.equal(isLandingRequest(text), true, text);
  for (const text of ["", "/selo-flow:pilot landing page", tags("#309 the landing: run /selo-flow:pilot land tags"), "Why did /selo-flow:pilot land tags fail?"]) assert.equal(isLandingRequest(text), false, text);
});

test("a move is followed through the command: chained, by a variable, in a quote or a heredoc", () => {
  const to = (command, cwd = root, isBash = true) => worktreeMove(command, cwd, isBash);
  assert.equal(to("cd .claude && cd worktrees/tags/api"), worktree);
  assert.equal(to("W=.claude/worktrees/tags; cd $W/api && ls"), worktree);
  assert.equal(to(`cd "${worktree}" && ls`), worktree);
  assert.equal(to(`(ls); if true; then cd ${worktree}; fi`), worktree);
  assert.equal(to("(ls .claude/worktrees)\ncd .claude/worktrees/tags"), worktree);
  assert.equal(to('echo "x; cd .claude/worktrees/tags"'), null);
  assert.equal(to("cat > a.txt <<'E'\ncd .claude/worktrees/tags\nE\nls"), null);
  assert.equal(to("cd .claude/worktrees && ls"), null, "the worktrees' folder is none of them");
  assert.equal(to("ls x=$(cd .claude/worktrees/tags && pwd)"), null);
  assert.equal(to("cd api && ls .claude/worktrees", worktree), null, "a session already there may work its way out");
  if (process.platform === "win32") assert.equal(to(`cd /${worktree[0].toLowerCase()}${worktree.slice(2)}`)?.toLowerCase(), worktree.toLowerCase());
});
