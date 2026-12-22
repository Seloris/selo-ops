#!/usr/bin/env node
// The person's selo settings, from the environment (the `env` block of ~/.claude/settings.json, or a project's
// .claude/settings.local.json), so skills and hooks read one place. SELO_ROUTING=on: a free change request runs
// `pilot` (scripts/lane-hint.mjs); anything else or absent: off.
// SELO_MODE, the approvals: manual (default) asks a fastlane's commit yes on baseBranch and a landing's yes;
// supervised commits without asking, the landing asks; auto asks neither. `commit` and `land` (auto | ask) derive from it.
// SELO_QUESTIONS, the questions: none | unforeseen | business | all (default), the default of `pilot`'s --questions.
// SELO_SINGLE_COMMIT=on: build and fastlane commit the work once, at its end (the default of --single-commit); else off.
// SELO_COMMIT_MESSAGE, what a commit says under its subject: detailed (default) | short | subject (rules.md, Commits).
// Migration for one version, when the new key is absent or empty: SELO_LAND=auto → auto, else SELO_COMMIT=auto →
// supervised, else manual; SELO_PILOT=auto → none, else all. An unknown value takes the default.
// The models (SELO_MODELS, SELO_MODEL_{ROLE}) and the efforts (SELO_EFFORT_{ROLE}) are the person's too: manifest.mjs
// resolves them into the manifest's `models` and `efforts`, which the skills already read. Prints { routing, mode, questions, singleCommit, commitMessage, commit, land } as JSON.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Absent or empty: the old key's value; unknown: the default.
const pick = (value, values, byDefault, old) => (!value ? old : values.includes(value) ? value : byDefault);

export const seloSettings = (env = process.env) => {
  const oldMode = env.SELO_LAND === "auto" ? "auto" : env.SELO_COMMIT === "auto" ? "supervised" : "manual";
  const mode = pick(env.SELO_MODE, ["manual", "supervised", "auto"], "manual", oldMode);
  const questions = pick(env.SELO_QUESTIONS, ["none", "unforeseen", "business", "all"], "all", env.SELO_PILOT === "auto" ? "none" : "all");
  return {
    routing: env.SELO_ROUTING === "on" ? "on" : "off",
    mode,
    questions,
    singleCommit: env.SELO_SINGLE_COMMIT === "on" ? "on" : "off",
    commitMessage: pick(env.SELO_COMMIT_MESSAGE, ["detailed", "short", "subject"], "detailed", "detailed"),
    commit: mode === "manual" ? "ask" : "auto",
    land: mode === "auto" ? "auto" : "ask",
  };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(seloSettings()) + "\n");
}
