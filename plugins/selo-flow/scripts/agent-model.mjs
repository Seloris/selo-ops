#!/usr/bin/env node
// PreToolUse hook on Agent / Task: a subagent of a selo project runs on its role's model, the person's setting
// (SELO_MODELS, SELO_MODEL_{ROLE}: manifest.mjs, resolveModels), whatever the call names. `selo-flow:reviewer` and `selo-flow:runner` always take their role's model; `Explore` and
// `Plan` take theirs only when the call names none; any other agent is untouched. One exception: a call whose
// prompt's first line is the skill's `Model override: {model}`, {model} the call's own (a model the person asked for,
// `--model`), passes on it. The skills keep passing the role's model: this hook is the guard, not the source. A wrong or missing model is denied with the expected
// model in the reason, never rewritten: a hook changing the input after auto mode's classifier reviewed it makes
// the classifier refuse the call. Nothing when the model is already right, outside a selo project, or on a
// manifest that fails to parse. Always exits 0.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findRoot, readManifest } from "./manifest.mjs";

// subagent_type → [role, always]. `always: false`: only when the call names no model.
export const AGENT_ROLES = {
  "selo-flow:reviewer": ["reviewer", true],
  reviewer: ["reviewer", true],
  "selo-flow:runner": ["runner", true],
  runner: ["runner", true],
  Explore: ["explorer", false],
  Plan: ["planner", false],
};

const named = (model) => typeof model === "string" && model.trim() !== "";

// The model a skill's `Model override: {model}` line names in the prompt, or null.
const override = (prompt) => (typeof prompt === "string" ? /^Model override: (\S+)/.exec(prompt)?.[1] ?? null : null);

// The call's input with its role's model, or null when it stays as it is. Pure.
export function enforceModel(toolInput, models) {
  if (!toolInput || typeof toolInput !== "object" || !models) return null;
  const entry = AGENT_ROLES[toolInput.subagent_type];
  if (!entry) return null;
  const [role, always] = entry;
  const target = models[role];
  if (!named(target)) return null;
  if (!always && named(toolInput.model)) return null;
  if (toolInput.model === target) return null;
  if (named(toolInput.model) && override(toolInput.prompt) === toolInput.model) return null;
  return { ...toolInput, model: target };
}

// The hook's output for one event, or null: the manifest found up the event's cwd, the models from `env`. Never throws.
export function hookOutput(event, env = process.env) {
  try {
    const input = event?.tool_input;
    if (!input || !AGENT_ROLES[input.subagent_type]) return null;
    const root = findRoot(event.cwd ?? process.cwd());
    if (root === null) return null;
    const fixed = enforceModel(input, readManifest(root, { env }).models);
    if (fixed === null) return null;
    const reason = `selo: a ${input.subagent_type} subagent runs on model "${fixed.model}" in this project (${named(input.model) ? `not "${input.model}"` : "none given"}). Call Agent again with model: "${fixed.model}"${named(input.model) && AGENT_ROLES[input.subagent_type][0] === "reviewer" ? `, or, when the person asked for ${input.model}, pass --model ${input.model} to the skill (it writes the line Model override: ${input.model} in the prompt; the role setting stays)` : ""}.`;
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
  } catch {
    return null;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  let event = null;
  try {
    event = JSON.parse(data.replace(/^\uFEFF/, "").trim() || "{}");
  } catch {
    process.exit(0);
  }
  const out = hookOutput(event);
  if (out !== null) process.stdout.write(JSON.stringify(out) + "\n");
  process.exit(0);
}
