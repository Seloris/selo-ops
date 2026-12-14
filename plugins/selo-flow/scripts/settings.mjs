#!/usr/bin/env node
// The person's selo settings, from the environment (the `env` block of ~/.claude/settings.json, or a project's
// .claude/settings.local.json, the project's winning), so skills and hooks read one place. SELO_ROUTING=on: a free
// change request runs `pilot` (scripts/lane-hint.mjs); anything else or absent: off.
// The flow settings, each absent, empty or unknown reading as its default:
// SELO_COMMITS (auto | ask): a fastlane's commits on baseBranch go without asking, or wait for the person's yes → `commit`.
// SELO_MERGE (auto | ask): a worktree's landing goes without asking, or waits for the person's yes → `land`.
// While SELO_COMMITS or SELO_MERGE is absent or empty, SELO_MODE reads for it: manual (default) → ask and ask;
// supervised → auto and ask; auto → auto and auto. `mode` prints SELO_MODE's value, for compatibility. Per file: the
// CLI reads the user file, then the project's .claude/settings.json and settings.local.json, a file's SELO_MODE
// standing for that file's own SELO_COMMITS and SELO_MERGE before the files overlay, so that a project still holding
// SELO_MODE beats the SELO_COMMITS a converted user file holds (Claude Code's merged env cannot say whose key it is).
// SELO_QUESTIONS, the questions: none | unforeseen | business | all (default), the default of `pilot`'s --questions.
// SELO_SINGLE_COMMIT=on: build and fastlane commit the work once, at its end (the default of --single-commit); else off.
// SELO_WORKTREE (always | never, default): `pilot` adds --worktree to a prompt without it when `always`.
// SELO_REVIEW (useful, default | always), SELO_CODE_REVIEW (no | open, default | useful | always), SELO_REFLECTION
// (notes, default | propose | off): stored here, honoured by the skills that read them.
// SELO_TARGET: the branch a work lands on; absent or not a branch name: null, the manifest's baseBranch.
// Migration for one version, when SELO_MODE is absent or empty: SELO_LAND=auto → auto, else SELO_COMMIT=auto →
// supervised, else manual; SELO_PILOT=auto → none, else all.
// The models (SELO_MODELS, SELO_MODEL_{ROLE}) are the person's too: manifest.mjs resolves them into the manifest's
// `models`, which the skills already read. Prints { routing, mode, questions, singleCommit, commit, land, worktree,
// review, codeReview, target, reflection } as JSON.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Absent or empty: the old key's value; unknown: the default.
const pick = (value, values, byDefault, old = byDefault) => (!value ? old : values.includes(value) ? value : byDefault);
// A branch name git would take, never an option: anything else reads as unset.
const branch = (value) => {
  const name = (value ?? "").trim();
  return /^[\w][\w./-]*$/.test(name) && !name.includes("..") && !name.endsWith(".lock") && !name.endsWith("/") ? name : null;
};

const modeOf = (value, old = "manual") => pick(value, ["manual", "supervised", "auto"], "manual", old);
const commitOf = (mode) => (mode === "manual" ? "ask" : "auto");
const landOf = (mode) => (mode === "auto" ? "auto" : "ask");
// The last file, in overlay order, that holds the key or a SELO_MODE standing for it; undefined when none does.
const perFile = (files, key, of) => files.reduce((value, file) => file[key] || (file.SELO_MODE ? of(modeOf(file.SELO_MODE)) : value), undefined);

// `files`: the `env` blocks of the settings files, in overlay order (user first); none: the env alone decides.
export const seloSettings = (env = process.env, files = []) => {
  const oldMode = env.SELO_LAND === "auto" ? "auto" : env.SELO_COMMIT === "auto" ? "supervised" : "manual";
  const mode = modeOf(env.SELO_MODE, oldMode);
  const questions = pick(env.SELO_QUESTIONS, ["none", "unforeseen", "business", "all"], "all", env.SELO_PILOT === "auto" ? "none" : "all");
  return {
    routing: env.SELO_ROUTING === "on" ? "on" : "off",
    mode,
    questions,
    singleCommit: env.SELO_SINGLE_COMMIT === "on" ? "on" : "off",
    commit: pick(perFile(files, "SELO_COMMITS", commitOf) ?? env.SELO_COMMITS, ["auto", "ask"], "ask", commitOf(mode)),
    land: pick(perFile(files, "SELO_MERGE", landOf) ?? env.SELO_MERGE, ["auto", "ask"], "ask", landOf(mode)),
    worktree: pick(env.SELO_WORKTREE, ["always", "never"], "never"),
    review: pick(env.SELO_REVIEW, ["useful", "always"], "useful"),
    codeReview: pick(env.SELO_CODE_REVIEW, ["no", "open", "useful", "always"], "open"),
    target: branch(env.SELO_TARGET),
    reflection: pick(env.SELO_REFLECTION, ["notes", "propose", "off"], "notes"),
  };
};

// `check-branch {name}`: the name as an argument, never through a shell, before any git command gets it: exit 0 when
// `branch()` reads it as a branch (a target, a --target, an entry's --base), else exit 1 with the reason.
export const checkBranch = (name) => (branch(name) === name ? null : `not a branch name: ${JSON.stringify(name ?? "")}`);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === "check-branch") {
  const refused = checkBranch(process.argv[3]);
  if (refused !== null) {
    process.stderr.write(`${refused}\n`);
    process.exit(1);
  }
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // A file missing or unreadable holds nothing; only its string values count, as Claude Code's env.
  const envOf = (path) => {
    try {
      const env = JSON.parse(readFileSync(path, "utf8")).env;
      return Object.fromEntries(Object.entries(env ?? {}).filter(([, v]) => typeof v === "string"));
    } catch {
      return {};
    }
  };
  const userDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
  const files = [join(userDir, "settings.json"), join(".claude", "settings.json"), join(".claude", "settings.local.json")].map(envOf);
  process.stdout.write(JSON.stringify(seloSettings(process.env, files)) + "\n");
}
