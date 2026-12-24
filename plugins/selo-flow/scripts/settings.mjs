#!/usr/bin/env node
// The person's selo settings, from the environment (the `env` block of ~/.claude/settings.json, a project's
// .claude/settings.local.json over it), so skills and hooks read one place. Prints them as JSON, the keys `seloSettings`
// returns. An absent, empty or unknown value reads as its default; what each means: rules.md, Settings.
// Selo Ops reads and writes the same keys (api/src/features/settings/): keep both in step.
// SELO_ROUTING=on: a free change request runs `pilot` (scripts/lane-hint.mjs).
// SELO_COMMITS → `commit`; while it is absent, SELO_MODE stands for it (manual asks, supervised and auto do not).
// `land`, whether a landing session skips the yes: from SELO_MODE=auto alone, which SELO_MERGE=ask takes away and
// SELO_MERGE=auto never gives (root CLAUDE.md, Landing: under it Selo Ops lands by itself, with --yes). In Selo Ops
// « Merge » never reads from SELO_MODE: `merge` prints SELO_MERGE alone, as there.
// Migration, while SELO_MODE is absent: SELO_LAND=auto → auto, else SELO_COMMIT=auto → supervised; while SELO_QUESTIONS is
// absent: SELO_PILOT=auto → none.
// `unapplied`: the values set that ask for something no selo rule does yet (a review that stops the work, another branch,
// a reflection step), which the work's report names. A value asking for none of it is already what happens.
// The models and the efforts (SELO_MODELS, SELO_MODEL_{ROLE}, SELO_EFFORT_{ROLE}) are the person's too: manifest.mjs
// resolves them into the manifest's `models` and `efforts`.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Absent or empty: the old key's value; unknown: the default.
const pick = (value, values, byDefault, old = byDefault) => (!value ? old : values.includes(value) ? value : byDefault);
// A branch name git takes, never an option; anything else reads as unset.
const branch = (value) => {
  const name = (value ?? "").trim();
  return /^\w[\w./-]*$/.test(name) && !name.includes("..") && !name.endsWith(".lock") && !name.endsWith("/") ? name : null;
};

// The `env` block of the local settings of the checkout `cwd` is in; {} without one that can be read.
export const projectEnv = (cwd = process.cwd()) => {
  let root = resolve(cwd);
  while (!existsSync(join(root, ".git")) && dirname(root) !== root) root = dirname(root);
  try {
    const env = JSON.parse(readFileSync(join(root, ".claude", "settings.local.json"), "utf8"))?.env;
    return env !== null && typeof env === "object" ? env : {};
  } catch {
    return {};
  }
};

// `project`: the project's own file. Its SELO_MODE stands for the keys that file lacks before it is laid over the user's,
// so the user's SELO_COMMITS or SELO_MERGE, which the merged environment shows, does not read there.
export const seloSettings = (env = process.env, project = {}) => {
  const own = (key) => (project.SELO_MODE && !project[key] ? undefined : env[key]);
  const oldMode = env.SELO_LAND === "auto" ? "auto" : env.SELO_COMMIT === "auto" ? "supervised" : "manual";
  const mode = pick(env.SELO_MODE, ["manual", "supervised", "auto"], "manual", oldMode);
  const approvals = ["auto", "ask"];
  const review = pick(env.SELO_REVIEW, ["useful", "always"], "useful");
  const codeReview = pick(env.SELO_CODE_REVIEW, ["no", "open", "useful", "always"], "useful");
  const target = branch(env.SELO_TARGET);
  const reflection = pick(env.SELO_REFLECTION, ["notes", "propose", "off"], "notes");
  return {
    routing: env.SELO_ROUTING === "on" ? "on" : "off",
    mode,
    questions: pick(env.SELO_QUESTIONS, ["none", "unforeseen", "business", "all"], "all", env.SELO_PILOT === "auto" ? "none" : "all"),
    singleCommit: env.SELO_SINGLE_COMMIT === "on" ? "on" : "off",
    commitMessage: pick(env.SELO_COMMIT_MESSAGE, ["detailed", "short", "subject"], "detailed"),
    commit: pick(own("SELO_COMMITS"), approvals, "ask", mode === "manual" ? "ask" : "auto"),
    land: mode === "auto" && pick(own("SELO_MERGE"), approvals, "ask", "auto") === "auto" ? "auto" : "ask",
    merge: pick(own("SELO_MERGE"), approvals, "ask"),
    worktree: pick(env.SELO_WORKTREE, ["always", "never"], "never"),
    review,
    codeReview,
    target,
    reflection,
    unapplied: [
      review === "always" && "SELO_REVIEW=always",
      codeReview === "always" && "SELO_CODE_REVIEW=always",
      target !== null && `SELO_TARGET=${target}`,
      reflection === "propose" && "SELO_REFLECTION=propose",
    ].filter(Boolean),
  };
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(seloSettings(process.env, projectEnv())) + "\n");
}
