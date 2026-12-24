import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { enforceEffort, enforceModel, hookOutput } from "../scripts/agent-model.mjs";
import { resolveEfforts, resolveModels } from "../scripts/manifest.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "..", "scripts", "agent-model.mjs");
const standard = resolveModels({});

// A throwaway project: a `.git` folder bounds findRoot. The models are the person's: the `env` of each call.
const project = (yaml = "name: demo\ncomponents:\n  - name: api\n    path: api\n") => {
  const dir = mkdtempSync(join(tmpdir(), "selo-agent-model-"));
  mkdirSync(join(dir, ".git"));
  writeFileSync(join(dir, "selo.yaml"), yaml);
  return dir;
};

// The model a deny output asks for, or null when the output is not a deny.
const expected = (out) => {
  const h = out?.hookSpecificOutput;
  return h?.permissionDecision === "deny" ? /model: "([^"]+)"/.exec(h.permissionDecisionReason)?.[1] ?? null : null;
};

const event = (cwd, tool_input) => ({ hook_event_name: "PreToolUse", tool_name: "Agent", cwd, tool_input });

// The person's own SELO_MODEL* and SELO_EFFORT* never reach the script: only the settings given.
const run = (stdin, models = {}) => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^SELO_(MODEL|EFFORT)/.test(k)));
  return spawnSync(process.execPath, [script], { input: stdin, encoding: "utf8", env: { ...env, ...models } });
};

test("enforceModel: reviewer and runner always take their role's model", () => {
  for (const [type, model] of [["selo-flow:reviewer", "opus"], ["reviewer", "opus"], ["selo-flow:runner", "haiku"], ["runner", "haiku"]]) {
    assert.equal(enforceModel({ subagent_type: type, prompt: "p" }, standard)?.model, model, `${type} with no model`);
    assert.equal(enforceModel({ subagent_type: type, prompt: "p", model: "sonnet" }, standard)?.model, model, `${type} on another model`);
  }
});

test("enforceModel: Explore and Plan take their role's model only when the call names none", () => {
  assert.equal(enforceModel({ subagent_type: "Explore", prompt: "p" }, standard)?.model, "haiku");
  assert.equal(enforceModel({ subagent_type: "Plan", prompt: "p" }, standard)?.model, "opus");
  assert.equal(enforceModel({ subagent_type: "Explore", prompt: "p", model: "sonnet" }, standard), null, "Explore with a model: kept");
  assert.equal(enforceModel({ subagent_type: "Plan", prompt: "p", model: "sonnet" }, standard), null, "Plan with a model: kept");
});

test("enforceModel: any other agent is untouched", () => {
  for (const type of ["general-purpose", "my-agent", "selo-flow:other", undefined]) {
    assert.equal(enforceModel({ subagent_type: type, prompt: "p", model: "sonnet" }, standard), null, String(type));
    assert.equal(enforceModel({ subagent_type: type, prompt: "p" }, standard), null, String(type));
  }
});

test("enforceModel: the implementer, the planner and the tester pass with no model only when their definition has the right one", () => {
  const lean = resolveModels({ SELO_MODELS: "lean" });
  for (const [type, role] of [["selo-flow:implementer", "implementer"], ["selo-flow:planner", "planner"], ["selo-flow:tester", "tester"]]) {
    assert.equal(enforceModel({ subagent_type: type, prompt: "p" }, standard), null, `${type}: opus in its definition`);
    assert.equal(enforceModel({ subagent_type: type, prompt: "p", model: "opus" }, standard), null, `${type} on its model`);
    assert.equal(enforceModel({ subagent_type: type, prompt: "p", model: "sonnet" }, standard)?.model, "opus", `${type} on another model`);
    assert.equal(enforceModel({ subagent_type: type, prompt: "p" }, { ...standard, [role]: "fable" })?.model, "fable", `${type}: the person's own model`);
  }
  assert.equal(enforceModel({ subagent_type: "selo-flow:tester", prompt: "p" }, lean)?.model, "sonnet", "lean");
  for (const type of ["implementer", "planner", "tester"]) assert.equal(enforceModel({ subagent_type: type, prompt: "p", model: "sonnet" }, standard), null, `a project's own ${type}`);
});

test("hookOutput: an effort set for the implementer is asked of it and of the tester, whose definition has none", () => {
  const dir = project();
  try {
    const reason = (type, env) => hookOutput(event(dir, { subagent_type: type, prompt: "p" }), env)?.hookSpecificOutput.permissionDecisionReason ?? null;
    assert.equal(reason("selo-flow:implementer", {}), null);
    assert.match(reason("selo-flow:implementer", { SELO_EFFORT_IMPLEMENTER: "high" }), /effort "high" \(none given; the person's setting SELO_EFFORT_IMPLEMENTER asks for it\)/);
    assert.match(reason("selo-flow:tester", { SELO_EFFORT_IMPLEMENTER: "high" }), /SELO_EFFORT_TESTER or, without it, SELO_EFFORT_IMPLEMENTER asks for it/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("enforceModel: a call already on its model gives nothing", () => {
  assert.equal(enforceModel({ subagent_type: "selo-flow:reviewer", model: "opus" }, standard), null);
  assert.equal(enforceModel({ subagent_type: "runner", model: "haiku" }, standard), null);
});

test("enforceModel: every other field of tool_input kept", () => {
  const input = { subagent_type: "selo-flow:runner", description: "runner · web tests", prompt: "run the tests", model: "opus", run_in_background: true, isolation: "worktree", extra: { a: [1, 2] } };
  assert.deepEqual(enforceModel(input, standard), { ...input, model: "haiku" });
  assert.equal(input.model, "opus", "the call's input is not mutated");
});

test("hookOutput: a wrong model is denied with the expected one, never rewritten", () => {
  const dir = project();
  try {
    const input = { subagent_type: "selo-flow:reviewer", description: "reviewer · work", prompt: "review", model: "sonnet" };
    const out = hookOutput(event(dir, input), {}).hookSpecificOutput;
    assert.equal(out.permissionDecision, "deny");
    assert.equal(out.updatedInput, undefined, "the input is never rewritten");
    assert.match(out.permissionDecisionReason, /model: "opus"/);
    mkdirSync(join(dir, "web", "src"), { recursive: true });
    assert.equal(expected(hookOutput(event(join(dir, "web", "src"), input), {})), "opus", "selo.yaml found up the cwd");
    assert.equal(hookOutput(event(dir, { ...input, model: "opus" }), {}), null, "already right: no output, the call passes as written");
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", prompt: "p" }), {})), "opus", "model missing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #214: a model the person asked for a review applies to its reviewers, through the line the skill writes.
test("enforceModel: the skill's override line lets a reviewer or runner run on the model it names", () => {
  const line = "Model override: fable (asked by the person)\nreview the work";
  assert.equal(enforceModel({ subagent_type: "selo-flow:reviewer", prompt: line, model: "fable" }, standard), null, "reviewer on fable");
  assert.equal(enforceModel({ subagent_type: "selo-flow:runner", prompt: line, model: "fable" }, standard), null, "runner on fable");
  assert.equal(enforceModel({ subagent_type: "selo-flow:reviewer", prompt: "Model override: sonnet\nreview", model: "fable" }, standard)?.model, "opus", "a line naming another model");
  assert.equal(enforceModel({ subagent_type: "selo-flow:reviewer", prompt: line }, standard)?.model, "opus", "a line but no model on the call");
  assert.equal(enforceModel({ subagent_type: "selo-flow:reviewer", prompt: "review, see Model override: fable", model: "fable" }, standard)?.model, "opus", "not a line of its own");
  assert.equal(enforceModel({ subagent_type: "selo-flow:runner", prompt: "run the tests", model: "fable" }, standard)?.model, "haiku", "no line: runner still enforced");
});

test("hookOutput: a reviewer asked on fable passes with the override, is denied without it, the reason naming --model", () => {
  const dir = project();
  try {
    const input = { subagent_type: "selo-flow:reviewer", description: "reviewer · all code", prompt: "Model override: fable (asked by the person)\nreview", model: "fable" };
    assert.equal(hookOutput(event(dir, input), {}), null);
    assert.equal(expected(hookOutput(event(dir, { ...input, prompt: "review\nModel override: fable" }), {})), "opus", "not the first line");
    const denied = hookOutput(event(dir, { ...input, prompt: "review" }), {});
    assert.equal(expected(denied), "opus");
    assert.match(denied.hookSpecificOutput.permissionDecisionReason, /--model fable/);
    const runner = hookOutput(event(dir, { subagent_type: "selo-flow:runner", prompt: "run", model: "fable" }), {});
    assert.doesNotMatch(runner.hookSpecificOutput.permissionDecisionReason, /--model/, "no skill passes --model to a runner");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// #300: an effort per role, guarded as the model is.
const efforts = resolveEfforts({ SELO_EFFORT_REVIEWER: "high", SELO_EFFORT_RUNNER: "low", SELO_EFFORT_EXPLORER: "medium", SELO_EFFORT_PLANNER: "xhigh" });

test("enforceEffort: reviewer and runner always take their role's effort", () => {
  for (const [type, effort] of [["selo-flow:reviewer", "high"], ["reviewer", "high"], ["selo-flow:runner", "low"], ["runner", "low"]]) {
    assert.equal(enforceEffort({ subagent_type: type, prompt: "p" }, efforts)?.effort, effort, `${type} with no effort`);
    assert.equal(enforceEffort({ subagent_type: type, prompt: "p", effort: "max" }, efforts)?.effort, effort, `${type} on another effort`);
    assert.equal(enforceEffort({ subagent_type: type, prompt: "p", effort }, efforts), null, `${type} already right`);
  }
});

test("enforceEffort: Explore and Plan take theirs only when the call names none, any other agent is untouched", () => {
  assert.equal(enforceEffort({ subagent_type: "Explore", prompt: "p" }, efforts)?.effort, "medium");
  assert.equal(enforceEffort({ subagent_type: "Plan", prompt: "p" }, efforts)?.effort, "xhigh");
  assert.equal(enforceEffort({ subagent_type: "Explore", prompt: "p", effort: "max" }, efforts), null);
  assert.equal(enforceEffort({ subagent_type: "Plan", prompt: "p", effort: "low" }, efforts), null);
  for (const type of ["general-purpose", "my-agent", undefined]) assert.equal(enforceEffort({ subagent_type: type, prompt: "p" }, efforts), null, String(type));
});

test("enforceEffort: no effort set, no check", () => {
  for (const type of ["selo-flow:reviewer", "runner", "Explore", "Plan"]) {
    assert.equal(enforceEffort({ subagent_type: type, prompt: "p" }, resolveEfforts({})), null, type);
    assert.equal(enforceEffort({ subagent_type: type, prompt: "p", effort: "max" }, resolveEfforts({})), null, `${type} with an effort`);
  }
});

test("enforceEffort: the override line, first or right after the model's, passes the call's own level only", () => {
  const call = (prompt, effort = "max") => enforceEffort({ subagent_type: "selo-flow:reviewer", prompt, effort }, efforts);
  const line = "Effort override: max (asked by the person)";
  const model = "Model override: fable (asked by the person)";
  assert.equal(call(`${line}\nreview`), null, "first");
  assert.equal(call(`${model}\n${line}\nreview`), null, "second, after the model's");
  assert.equal(call(`${model}\r\n${line}\r\nreview`), null, "CRLF");
  assert.equal(call(`review\n${line}`)?.effort, "high", "second, after another line");
  assert.equal(call(`${model}\nreview\n${line}`)?.effort, "high", "third");
  assert.equal(call(`${line}\nreview`, "low")?.effort, "high", "not the call's level");
  assert.equal(call(`${line}\nreview`, null)?.effort, "high", "a line but no effort on the call");
});

test("hookOutput: a wrong effort is denied with the expected one, the model named only when it is wrong too", () => {
  const dir = project();
  const env = { SELO_EFFORT_REVIEWER: "high" };
  const reason = (input, e = env) => hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", prompt: "review", ...input }), e)?.hookSpecificOutput.permissionDecisionReason ?? null;
  try {
    const missing = reason({ model: "opus" });
    assert.match(missing, /effort: "high"/);
    assert.match(missing, /SELO_EFFORT_REVIEWER/, "the person's setting asks for it");
    assert.doesNotMatch(missing, /model: "/);
    assert.doesNotMatch(missing, /--effort/, "nothing asked on the call");
    assert.match(reason({ model: "opus", effort: "max" }), /--effort max/);
    const both = reason({ model: "fable", effort: "max" });
    assert.match(both, /model: "opus", effort: "high"/, "one denial names both");
    assert.match(both, /--model fable --effort max/);
    assert.equal(reason({ model: "opus", effort: "high" }), null, "both right");
    assert.equal(reason({ model: "opus" }, {}), null, "no effort set");
    assert.equal(reason({ model: "opus", effort: "max" }, {}), null, "no effort set, one on the call");
    assert.equal(reason({ model: "opus" }, { SELO_EFFORT_REVIEWER: "huge" }), null, "an unknown effort is no check");
    const asked = "Model override: fable (asked by the person)\nEffort override: max (asked by the person)\nreview";
    assert.equal(reason({ model: "fable", effort: "max", prompt: asked }), null, "both asked by the person");
    const modelLine = reason({ model: "fable", effort: "max", prompt: "Model override: fable (asked by the person)\nreview" });
    assert.match(modelLine, /Effort override: max, first, or right after the Model override line/, "where the missing line goes");
    assert.doesNotMatch(modelLine, /model: "/, "the model is already let through");
    assert.doesNotMatch(both, /right after/, "both lines given in order");
    const runner = hookOutput(event(dir, { subagent_type: "selo-flow:runner", model: "haiku", effort: "max" }), { SELO_EFFORT_RUNNER: "low" });
    assert.doesNotMatch(runner.hookSpecificOutput.permissionDecisionReason, /--effort/, "no skill passes --effort to a runner");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: no setting gives the standard preset", () => {
  const dir = project();
  try {
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "Explore", prompt: "p" }), {})), "haiku");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: the person's lean preset", () => {
  const dir = project();
  const lean = { SELO_MODELS: "lean" };
  try {
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", model: "sonnet" }), lean)), "opus");
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "selo-flow:runner", model: "sonnet" }), lean)), "haiku");
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "Plan" }), lean)), "opus");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: the person overriding one role", () => {
  const dir = project();
  const env = { SELO_MODEL_REVIEWER: "fable" };
  try {
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", model: "opus" }), env)), "fable");
    assert.equal(hookOutput(event(dir, { subagent_type: "selo-flow:runner", model: "haiku" }), env), null, "the other roles keep the preset");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: an unknown preset reads as standard", () => {
  const dir = project();
  try {
    assert.equal(expected(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", model: "sonnet" }), { SELO_MODELS: "nope" })), "opus");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: no selo.yaml gives nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "selo-agent-model-"));
  mkdirSync(join(dir, ".git"));
  try {
    assert.equal(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", model: "sonnet" }), {}), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hookOutput: a broken manifest gives nothing", () => {
  const dir = project("name: demo\n");
  try {
    assert.equal(hookOutput(event(dir, { subagent_type: "selo-flow:reviewer", model: "sonnet" }), {}), null, "no components");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("script: prints the output from the person's environment, nothing on a broken manifest or bad stdin, always exit 0", () => {
  const dir = project();
  const broken = project("name: demo\n");
  try {
    const ok = run(JSON.stringify(event(dir, { subagent_type: "selo-flow:runner", prompt: "p", model: "opus" })));
    assert.equal(ok.status, 0);
    assert.equal(expected(JSON.parse(ok.stdout)), "haiku");
    const right = run(JSON.stringify(event(dir, { subagent_type: "selo-flow:runner", model: "haiku" })));
    assert.equal(right.status, 0);
    assert.equal(right.stdout, "", "already right");
    const mine = run(JSON.stringify(event(dir, { subagent_type: "selo-flow:runner", model: "haiku" })), { SELO_MODEL_RUNNER: "sonnet" });
    assert.equal(expected(JSON.parse(mine.stdout)), "sonnet", "the person's setting");
    const bad = run(JSON.stringify(event(broken, { subagent_type: "selo-flow:runner", model: "opus" })));
    assert.equal(bad.status, 0);
    assert.equal(bad.stdout, "", "broken manifest");
    for (const stdin of ["not json", "", "null", "{}"]) {
      const r = run(stdin);
      assert.equal(r.status, 0, JSON.stringify(stdin));
      assert.equal(r.stdout, "", JSON.stringify(stdin));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(broken, { recursive: true, force: true });
  }
});
