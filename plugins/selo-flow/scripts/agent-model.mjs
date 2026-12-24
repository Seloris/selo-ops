#!/usr/bin/env node
// PreToolUse hook on Agent / Task: a subagent of a selo project runs on its role's model and effort, the person's
// settings (SELO_MODELS, SELO_MODEL_{ROLE}, SELO_EFFORT_{ROLE}: manifest.mjs), whatever the call names.
// The plugin's own agents always take their role's, a call that names no model passing when the agent's definition
// already has the right one; `Explore` and `Plan` take each only when the call does not name it; any other agent is
// untouched; a role with no effort set has none checked. One exception: a call
// whose prompt opens with the skill's `Model override: {model}`, `Effort override: {level}` (first, or right after the
// model's), each the call's own (what the person asked for a review, `--model`, `--effort`), passes on it. The skills
// keep passing both: this hook is the guard, not the source. A wrong or missing one is denied with what is expected in
// the reason, never rewritten: a hook changing the input after auto mode's classifier reviewed it makes the classifier
// refuse the call. Nothing when both are already right, outside a selo project, or on a manifest that fails to parse.
// Always exits 0.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findRoot, readManifest } from "./manifest.mjs";

// subagent_type → [role, always]. `always: false`: only when the call names none.
export const AGENT_ROLES = {
  "selo-flow:reviewer": ["reviewer", true],
  reviewer: ["reviewer", true],
  "selo-flow:runner": ["runner", true],
  runner: ["runner", true],
  "selo-flow:implementer": ["implementer", true],
  "selo-flow:planner": ["planner", true],
  "selo-flow:tester": ["tester", true],
  Explore: ["explorer", false],
  Plan: ["planner", false],
};

const named = (value) => typeof value === "string" && value.trim() !== "";

// What a plugin agent's definition gives for `field` (`model: opus`), or null: a call that names none runs on it.
const defined = (type, field) => {
  const name = /^selo-flow:(\w+)$/.exec(type)?.[1];
  if (!name) return null;
  try {
    const text = readFileSync(fileURLToPath(new URL(`../agents/${name}.md`, import.meta.url)), "utf8");
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
    return new RegExp(`^${field}: *(\\S+)`, "m").exec(front)?.[1] ?? null;
  } catch {
    return null;
  }
};

// What the skill's override lines name in the prompt, by the call's field.
const OVERRIDES = {
  model: /^Model override: (\S+)/,
  effort: /^(?:Model override: [^\n]*\n)?Effort override: (\S+)/,
};

// The call's input with its role's `field`, or null when it stays as it is.
const enforce = (field) => (toolInput, byRole) => {
  if (!toolInput || typeof toolInput !== "object" || !byRole) return null;
  const entry = AGENT_ROLES[toolInput.subagent_type];
  if (!entry) return null;
  const [role, always] = entry;
  const target = byRole[role];
  const own = named(toolInput[field]) ? toolInput[field] : defined(toolInput.subagent_type, field);
  if (!named(target)) return null;
  if (!always && named(own)) return null;
  if (own === target) return null;
  if (named(own) && typeof toolInput.prompt === "string" && OVERRIDES[field].exec(toolInput.prompt)?.[1] === own) return null;
  return { ...toolInput, [field]: target };
};
export const enforceModel = enforce("model");
export const enforceEffort = enforce("effort");

// The denial's reason: what is wrong (`[field, expected, given]`), the call to make, and for a reviewer the options.
const denial = (type, wrong) => {
  const role = AGENT_ROLES[type][0];
  const runs = wrong.map(([field, want, own]) =>
    `${field} "${want}" (${named(own) ? `not "${own}"` : "none given"}${field === "effort" ? `; the person's setting SELO_EFFORT_${role.toUpperCase()}${role === "tester" ? " or, without it, SELO_EFFORT_IMPLEMENTER" : ""} asks for it` : ""})`);
  const asked = role === "reviewer" ? wrong.filter(([, , own]) => named(own)) : [];
  const options = asked.map(([field, , own]) => `--${field} ${own}`).join(" ");
  const lines = asked.map(([field, , own]) => `${field === "model" ? "Model" : "Effort"} override: ${own}`).join(", then ");
  // An effort line put above a valid model line would get the call denied on its model.
  const place = asked.length === 1 && asked[0][0] === "effort" ? ", first, or right after the Model override line" : "";
  return `selo: a ${type} subagent runs on ${runs.join(" and ")} in this project. Call Agent again with ${wrong.map(([field, want]) => `${field}: "${want}"`).join(", ")}${asked.length ? `, or, when the person asked for ${asked.map(([, , own]) => own).join(" and ")}, pass ${options} to the skill (it opens the prompt with ${lines}${place}; the role setting stays)` : ""}.`;
};

// The hook's output for one event, or null: the manifest found up the event's cwd, the models and efforts from `env`. Never throws.
export function hookOutput(event, env = process.env) {
  try {
    const input = event?.tool_input;
    if (!input || !AGENT_ROLES[input.subagent_type]) return null;
    const root = findRoot(event.cwd ?? process.cwd());
    if (root === null) return null;
    const { models, efforts } = readManifest(root, { env });
    const wrong = [["model", enforceModel(input, models)], ["effort", enforceEffort(input, efforts)]]
      .filter(([, fixed]) => fixed !== null)
      .map(([field, fixed]) => [field, fixed[field], input[field]]);
    if (!wrong.length) return null;
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: denial(input.subagent_type, wrong) } };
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
