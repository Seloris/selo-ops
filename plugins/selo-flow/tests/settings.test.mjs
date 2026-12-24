import "./long-temp.mjs";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { projectEnv, seloSettings } from "../scripts/settings.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "settings.mjs");
const DEFAULTS = {
  routing: "off", mode: "manual", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "ask", land: "ask",
  merge: "ask", worktree: "never", review: "useful", codeReview: "useful", target: null, reflection: "notes", unapplied: [],
};

// A checkout whose local settings file holds `text` (none when null), never the person's own.
const folders = [];
after(() => folders.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const checkout = (text) => {
  const root = mkdtempSync(join(tmpdir(), "selo-settings-"));
  folders.push(root);
  mkdirSync(join(root, ".git"));
  mkdirSync(join(root, ".claude"));
  mkdirSync(join(root, "web"));
  if (text !== null) writeFileSync(join(root, ".claude", "settings.local.json"), text);
  return root;
};

test("seloSettings: off, manual and all by default", () => {
  assert.deepEqual(seloSettings({}), DEFAULTS);
  assert.equal(seloSettings({ SELO_ROUTING: "on" }).routing, "on");
  assert.equal(seloSettings({ SELO_ROUTING: "auto" }).routing, "off");
});

test("seloSettings: each SELO_MODE and its derived commit and land", () => {
  assert.deepEqual(seloSettings({ SELO_MODE: "manual" }), DEFAULTS);
  assert.deepEqual(seloSettings({ SELO_MODE: "supervised" }), { ...DEFAULTS, mode: "supervised", commit: "auto", land: "ask" });
  assert.deepEqual(seloSettings({ SELO_MODE: "auto" }), { ...DEFAULTS, mode: "auto", commit: "auto", land: "auto" });
});

test("seloSettings: SELO_COMMITS, each value, over SELO_MODE and the old keys", () => {
  for (const v of ["auto", "ask"]) assert.equal(seloSettings({ SELO_COMMITS: v }).commit, v);
  assert.equal(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "ask" }).commit, "ask");
  assert.equal(seloSettings({ SELO_MODE: "manual", SELO_COMMITS: "auto" }).commit, "auto");
  assert.equal(seloSettings({ SELO_COMMIT: "auto", SELO_COMMITS: "ask" }).commit, "ask");
  // Emptied: unset, SELO_MODE reads. Unknown: the default, never SELO_MODE.
  assert.equal(seloSettings({ SELO_MODE: "supervised", SELO_COMMITS: "" }).commit, "auto");
  assert.equal(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "yes" }).commit, "ask");
  assert.equal(seloSettings({ SELO_COMMITS: "auto" }).land, "ask", "a commit's yes is no landing's");
});

test("seloSettings: SELO_MERGE is printed, and only takes a landing's yes away", () => {
  for (const v of ["auto", "ask"]) assert.equal(seloSettings({ SELO_MERGE: v }).merge, v);
  assert.equal(seloSettings({ SELO_MERGE: "auto" }).land, "ask", "Selo Ops lands under it, with --yes; a session asks");
  assert.equal(seloSettings({ SELO_MERGE: "auto", SELO_MODE: "supervised" }).land, "ask");
  assert.equal(seloSettings({ SELO_MERGE: "auto", SELO_MODE: "auto" }).land, "auto");
  assert.equal(seloSettings({ SELO_MERGE: "ask", SELO_MODE: "auto" }).land, "ask");
  assert.equal(seloSettings({ SELO_MERGE: "ask", SELO_LAND: "auto" }).land, "ask");
  assert.equal(seloSettings({ SELO_MERGE: "always", SELO_MODE: "auto" }).land, "ask", "unknown: the default");
  assert.equal(seloSettings({ SELO_MERGE: "", SELO_MODE: "auto" }).land, "auto", "emptied: unset");
  assert.equal(seloSettings({ SELO_MODE: "auto" }).merge, "ask", "« Merge » never reads from SELO_MODE");
});

test("seloSettings: worktree, review, codeReview and reflection, each value, else the default", () => {
  const cases = {
    worktree: ["SELO_WORKTREE", ["always", "never"], "never"],
    review: ["SELO_REVIEW", ["useful", "always"], "useful"],
    codeReview: ["SELO_CODE_REVIEW", ["no", "open", "useful", "always"], "useful"],
    reflection: ["SELO_REFLECTION", ["notes", "propose", "off"], "notes"],
  };
  for (const [key, [name, values, byDefault]] of Object.entries(cases)) {
    for (const v of values) assert.equal(seloSettings({ [name]: v })[key], v, `${name}=${v}`);
    for (const v of [undefined, "", "sometimes", "ALWAYS"]) assert.equal(seloSettings({ [name]: v })[key], byDefault, `${name}=${v}`);
  }
});

test("seloSettings: SELO_TARGET a branch name, else null (the base branch)", () => {
  assert.equal(seloSettings({ SELO_TARGET: "develop" }).target, "develop");
  assert.equal(seloSettings({ SELO_TARGET: " release/2.0 " }).target, "release/2.0");
  for (const v of [undefined, "", "  ", "-f", "a..b", "a b", "main.lock", "feat/", "a;rm"]) assert.equal(seloSettings({ SELO_TARGET: v }).target, null, `SELO_TARGET=${v}`);
});

test("seloSettings: unapplied names what is set and no rule does yet, never a default nor what already happens", () => {
  const set = { SELO_REVIEW: "always", SELO_CODE_REVIEW: "always", SELO_TARGET: "develop", SELO_REFLECTION: "propose" };
  assert.deepEqual(seloSettings(set).unapplied, ["SELO_REVIEW=always", "SELO_CODE_REVIEW=always", "SELO_TARGET=develop", "SELO_REFLECTION=propose"]);
  for (const v of ["no", "open", "useful"]) assert.deepEqual(seloSettings({ SELO_CODE_REVIEW: v }).unapplied, [], v);
  assert.deepEqual(seloSettings({ SELO_REFLECTION: "off" }).unapplied, []);
  assert.deepEqual(seloSettings({ SELO_REVIEW: "useful", SELO_CODE_REVIEW: "sometimes", SELO_TARGET: "-f", SELO_REFLECTION: "notes" }).unapplied, []);
  assert.deepEqual(seloSettings({ SELO_COMMITS: "auto", SELO_WORKTREE: "always", SELO_MERGE: "auto" }).unapplied, []);
});

test("seloSettings: a project's own SELO_MODE reads at its level, over the user's SELO_COMMITS and SELO_MERGE", () => {
  const manual = { SELO_MODE: "manual" };
  assert.equal(seloSettings({ ...manual, SELO_COMMITS: "auto" }, manual).commit, "ask");
  assert.equal(seloSettings({ ...manual, SELO_MERGE: "auto" }, manual).merge, "ask");
  const auto = { SELO_MODE: "auto" };
  assert.equal(seloSettings({ ...auto, SELO_COMMITS: "ask" }, auto).commit, "auto");
  // The project's own new key wins over its SELO_MODE; its file without a SELO_MODE changes nothing.
  assert.equal(seloSettings({ ...manual, SELO_COMMITS: "auto" }, { ...manual, SELO_COMMITS: "auto" }).commit, "auto");
  assert.equal(seloSettings({ ...auto, SELO_MERGE: "ask" }, { ...auto, SELO_MERGE: "ask" }).land, "ask");
  assert.equal(seloSettings({ SELO_MODE: "manual", SELO_COMMITS: "auto" }, {}).commit, "auto");
  assert.equal(seloSettings({ SELO_MODE: "manual", SELO_COMMITS: "auto" }, { SELO_MODE: "" }).commit, "auto");
});

test("projectEnv: the env of the checkout's local settings, from any folder of it, {} when it cannot be read", () => {
  const root = checkout('{ "env": { "SELO_MODE": "manual" } }');
  assert.deepEqual(projectEnv(root), { SELO_MODE: "manual" });
  assert.deepEqual(projectEnv(join(root, "web")), { SELO_MODE: "manual" });
  for (const text of [null, "{ not json", "null", "[]", "{}", '{ "env": null }', '{ "env": "x" }']) assert.deepEqual(projectEnv(checkout(text)), {}, String(text));
});

test("seloSettings: each SELO_QUESTIONS value", () => {
  for (const q of ["none", "unforeseen", "business", "all"]) assert.equal(seloSettings({ SELO_QUESTIONS: q }).questions, q);
});

test("seloSettings: SELO_SINGLE_COMMIT on, anything else off", () => {
  assert.equal(seloSettings({ SELO_SINGLE_COMMIT: "on" }).singleCommit, "on");
  for (const v of [undefined, "", "off", "yes", "ON"]) assert.equal(seloSettings({ SELO_SINGLE_COMMIT: v }).singleCommit, "off");
});

test("seloSettings: each SELO_COMMIT_MESSAGE value, detailed when absent, empty or unknown", () => {
  for (const v of ["subject", "short", "detailed"]) assert.equal(seloSettings({ SELO_COMMIT_MESSAGE: v }).commitMessage, v);
  for (const v of [undefined, "", "Short", "long"]) assert.equal(seloSettings({ SELO_COMMIT_MESSAGE: v }).commitMessage, "detailed");
});

test("seloSettings: unknown values take the defaults, never the old keys", () => {
  assert.deepEqual(seloSettings({ SELO_MODE: "yes", SELO_QUESTIONS: "some", SELO_LAND: "auto", SELO_PILOT: "auto" }), DEFAULTS);
});

test("seloSettings: the old keys migrated when the new ones are absent", () => {
  assert.equal(seloSettings({ SELO_LAND: "auto" }).mode, "auto");
  assert.equal(seloSettings({ SELO_LAND: "auto", SELO_COMMIT: "auto" }).mode, "auto");
  assert.equal(seloSettings({ SELO_COMMIT: "auto" }).mode, "supervised");
  assert.equal(seloSettings({ SELO_COMMIT: "yes", SELO_LAND: "yes" }).mode, "manual");
  assert.equal(seloSettings({ SELO_PILOT: "auto" }).questions, "none");
  assert.equal(seloSettings({ SELO_PILOT: "on" }).questions, "all");
  // An emptied key is an unset one: the old key migrates.
  assert.equal(seloSettings({ SELO_MODE: "", SELO_LAND: "auto" }).mode, "auto");
  assert.equal(seloSettings({ SELO_QUESTIONS: "", SELO_PILOT: "auto" }).questions, "none");
});

test("seloSettings: a new key wins over an old one", () => {
  assert.equal(seloSettings({ SELO_MODE: "manual", SELO_LAND: "auto", SELO_COMMIT: "auto" }).mode, "manual");
  assert.equal(seloSettings({ SELO_QUESTIONS: "business", SELO_PILOT: "auto" }).questions, "business");
});

test("CLI: prints every key of its environment as JSON, the checkout's local file read", () => {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SELO_")));
  const run = (cwd, env) => {
    const out = spawnSync(process.execPath, [script], { cwd, env: { ...clean, ...env }, encoding: "utf8" });
    assert.equal(out.status, 0, out.stderr);
    return JSON.parse(out.stdout);
  };
  assert.deepEqual(run(checkout(null), {
    SELO_ROUTING: "on", SELO_MODE: "supervised", SELO_QUESTIONS: "business", SELO_SINGLE_COMMIT: "on", SELO_COMMIT_MESSAGE: "short",
    SELO_MERGE: "auto", SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "open", SELO_TARGET: "develop", SELO_REFLECTION: "propose",
  }), {
    routing: "on", mode: "supervised", questions: "business", singleCommit: "on", commitMessage: "short", commit: "auto", land: "ask",
    merge: "auto", worktree: "always", review: "always", codeReview: "open", target: "develop", reflection: "propose",
    unapplied: ["SELO_REVIEW=always", "SELO_TARGET=develop", "SELO_REFLECTION=propose"],
  });
  assert.equal(run(checkout('{ "env": { "SELO_MODE": "manual" } }'), { SELO_MODE: "manual", SELO_COMMITS: "auto" }).commit, "ask");
});
