import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(root, path), "utf8");

// Selo Ops #206: a side question asked while a mockup loop waited got the done footer, and the session read as job-done.
test("rules: a turn answering a side question during a paused work never ends with the done footer", () => {
  const rules = read("reference/rules-ops.md");
  const endOfTurn = rules.slice(rules.indexOf("## End of turn"), rules.indexOf("## Marks"));
  assert.match(endOfTurn, /\*\*A paused work\.\*\*[^\n]*never ends with the done footer/);
  assert.match(endOfTurn, /A free request answered without a commit, with no work paused in the session/);
});

test("rules: the skills that pause a work point to the paused-work rule", () => {
  // pilot's autonomous mockup loop lives in the orchestrator sheet, fastlane's iterate loop beside its skill.
  const homes = {
    pilot: "reference/rules-orchestrator.md",
    mockup: "skills/mockup/SKILL.md",
    fastlane: "skills/fastlane/iterate.md",
    blueprint: "skills/blueprint/SKILL.md",
    build: "skills/build/SKILL.md",
  };
  for (const [skill, file] of Object.entries(homes)) {
    assert.ok(read(file).includes("**A paused work**"), skill);
  }
});

// Selo Ops #273: advanced dev mode, the plan then one file per turn, each validated by the person.
const argumentHint = (file) => /^argument-hint: "(.*)"$/m.exec(read(file))?.[1] ?? "";

test("step-by-step: pilot, fastlane and build take --step-by-step, before --worktree, and read its rules", () => {
  for (const skill of ["pilot", "fastlane", "build"]) {
    const file = `skills/${skill}/SKILL.md`;
    const hint = argumentHint(file);
    assert.ok(hint.includes("[--step-by-step]"), `${skill} argument-hint`);
    assert.ok(hint.indexOf("[--step-by-step]") < hint.indexOf("[--worktree"), `${skill}: --step-by-step before --worktree`);
    const text = read(file);
    assert.ok(text.includes("`rules-step-by-step.md` with ` --step-by-step`"), `${skill} reads the rules`);
    assert.match(text, /## Step by step\n\n[^\n]*in the person's own session|## Step by step\n\n[^\n]*runs in this session, never as a subagent/, `${skill} runs in the session`);
  }
  for (const skill of ["blueprint", "mockup", "review", "grill", "try"]) {
    assert.ok(!argumentHint(`skills/${skill}/SKILL.md`).includes("--step-by-step"), `${skill} never takes it`);
  }
});

test("step-by-step: a build announces one plan per stage", () => {
  const build = read("skills/build/SKILL.md");
  const section = build.slice(build.indexOf("## Step by step"), build.indexOf("## Autonomous mode"));
  assert.match(section, /Each stage announces its own plan/);
  assert.match(read("reference/rules-step-by-step.md"), /a build: before each stage's code, one plan per stage/);
});

test("step-by-step: the rules name the step marks and a step turn never ends on a question nor the footer", () => {
  const steps = read("reference/rules-step-by-step.md");
  assert.ok(steps.includes('ops.mjs step {plan|file|change|done} "{plan file}"'));
  assert.match(steps, /the first file not validated/);
  assert.match(steps, /never a question nor the done footer/);
  assert.match(steps, /test files first/);
  assert.match(steps, /never one per file/);
  assert.ok(read("reference/rules.md").includes("| `rules-step-by-step.md` |"));
  const ops = read("reference/rules-ops.md");
  assert.ok(ops.includes('ops.mjs step {plan|file|change|done} "{plan file}"'));
  assert.match(ops, /\*\*A step turn\*\*[^\n]*never a question nor the footer/);
});

test("step-by-step: ops.mjs accepts a step mark, silently", () => {
  for (const step of ["plan", "file", "change", "done"]) {
    const r = spawnSync(process.execPath, [join(root, "scripts/ops.mjs"), "step", step, "C:/tmp/selo/steps/x.json"], { encoding: "utf8" });
    assert.equal(r.status, 0, step);
    assert.equal(r.stdout, "", step);
    assert.equal(r.stderr, "", step);
  }
});
