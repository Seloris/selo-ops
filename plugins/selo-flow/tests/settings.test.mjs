import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { seloSettings } from "../scripts/settings.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "settings.mjs");

const DEFAULTS = {
  routing: "off", mode: "manual", questions: "all", singleCommit: "off", commit: "ask", land: "ask",
  worktree: "never", review: "useful", codeReview: "open", target: null, reflection: "notes",
};

test("seloSettings: every default when nothing is set", () => {
  assert.deepEqual(seloSettings({}), DEFAULTS);
  assert.equal(seloSettings({ SELO_ROUTING: "on" }).routing, "on");
  assert.equal(seloSettings({ SELO_ROUTING: "auto" }).routing, "off");
});

test("seloSettings: each SELO_MODE maps commit and land while the new keys are absent", () => {
  assert.deepEqual(seloSettings({ SELO_MODE: "manual" }), DEFAULTS);
  assert.deepEqual(seloSettings({ SELO_MODE: "supervised" }), { ...DEFAULTS, mode: "supervised", commit: "auto", land: "ask" });
  assert.deepEqual(seloSettings({ SELO_MODE: "auto" }), { ...DEFAULTS, mode: "auto", commit: "auto", land: "auto" });
  // An emptied new key is an unset one: SELO_MODE reads.
  assert.equal(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "", SELO_MERGE: "" }).land, "auto");
});

test("seloSettings: SELO_COMMITS and SELO_MERGE, each value, each winning over SELO_MODE on its own", () => {
  for (const v of ["auto", "ask"]) {
    assert.equal(seloSettings({ SELO_COMMITS: v }).commit, v);
    assert.equal(seloSettings({ SELO_MERGE: v }).land, v);
  }
  assert.deepEqual(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "ask" }), { ...DEFAULTS, mode: "auto", commit: "ask", land: "auto" });
  assert.deepEqual(seloSettings({ SELO_MODE: "manual", SELO_MERGE: "auto" }), { ...DEFAULTS, land: "auto" });
  // Unknown: the default, never SELO_MODE (the file holds the key).
  assert.equal(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "yes", SELO_MERGE: "always" }).commit, "ask");
  assert.equal(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "yes", SELO_MERGE: "always" }).land, "ask");
});

test("seloSettings: SELO_COMMIT (old) and SELO_COMMITS (new) never read for each other", () => {
  assert.equal(seloSettings({ SELO_COMMITS: "auto" }).mode, "manual");
  assert.equal(seloSettings({ SELO_COMMIT: "auto", SELO_COMMITS: "ask" }).commit, "ask");
  assert.equal(seloSettings({ SELO_COMMIT: "auto" }).commit, "auto");
});

test("seloSettings: each flow setting's values, unknown and absent", () => {
  const cases = {
    worktree: ["SELO_WORKTREE", ["always", "never"], "never"],
    review: ["SELO_REVIEW", ["useful", "always"], "useful"],
    codeReview: ["SELO_CODE_REVIEW", ["no", "open", "useful", "always"], "open"],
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

test("check-branch: exit 0 for a branch name given as an argument, exit 1 with the reason for anything else", () => {
  for (const name of ["develop", "feat/user/daniel", "release/2.0"]) assert.equal(spawnSync(process.execPath, [script, "check-branch", name], { encoding: "utf8" }).status, 0, name);
  for (const name of ["-f", "--upload-pack=evil", "a..b", "a b", " develop", "main.lock", "feat/", "a;rm", "$(x)", "`x`", ""]) {
    const out = spawnSync(process.execPath, [script, "check-branch", name], { encoding: "utf8" });
    assert.equal(out.status, 1, name);
    assert.match(out.stderr, /not a branch name/);
  }
  assert.equal(spawnSync(process.execPath, [script, "check-branch"], { encoding: "utf8" }).status, 1, "no name");
});

test("seloSettings: each SELO_QUESTIONS value", () => {
  for (const q of ["none", "unforeseen", "business", "all"]) assert.equal(seloSettings({ SELO_QUESTIONS: q }).questions, q);
});

test("seloSettings: SELO_SINGLE_COMMIT on, anything else off", () => {
  assert.equal(seloSettings({ SELO_SINGLE_COMMIT: "on" }).singleCommit, "on");
  for (const v of [undefined, "", "off", "yes", "ON"]) assert.equal(seloSettings({ SELO_SINGLE_COMMIT: v }).singleCommit, "off");
});

test("seloSettings: unknown values take the defaults, never the old keys", () => {
  assert.deepEqual(seloSettings({ SELO_MODE: "yes", SELO_QUESTIONS: "some", SELO_LAND: "auto", SELO_PILOT: "auto" }), DEFAULTS);
});

test("seloSettings: the old keys migrated when the new ones are absent", () => {
  assert.equal(seloSettings({ SELO_LAND: "auto" }).mode, "auto");
  assert.equal(seloSettings({ SELO_LAND: "auto" }).land, "auto");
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
  assert.equal(seloSettings({ SELO_MERGE: "ask", SELO_LAND: "auto" }).land, "ask");
  assert.equal(seloSettings({ SELO_QUESTIONS: "business", SELO_PILOT: "auto" }).questions, "business");
});

test("seloSettings: per file, a file's SELO_MODE stands for its own SELO_COMMITS and SELO_MERGE before the overlay", () => {
  // A user file converted to SELO_COMMITS/SELO_MERGE auto, a project still holding SELO_MODE manual: the project wins.
  const user = { SELO_COMMITS: "auto", SELO_MERGE: "auto" };
  const project = { SELO_MODE: "manual" };
  const merged = { ...user, ...project };
  assert.deepEqual(seloSettings(merged, [user, {}, project]), { ...DEFAULTS, commit: "ask", land: "ask" });
  // The reverse: a user SELO_MODE auto, a project holding only SELO_COMMITS ask: Merge inherited from the user's mode.
  assert.deepEqual(seloSettings({ SELO_MODE: "auto", SELO_COMMITS: "ask" }, [{ SELO_MODE: "auto" }, {}, { SELO_COMMITS: "ask" }]), { ...DEFAULTS, mode: "auto", commit: "ask", land: "auto" });
  // A file's own new key beats its own SELO_MODE; an empty one does not.
  assert.equal(seloSettings({}, [{ SELO_MODE: "auto", SELO_MERGE: "ask" }]).land, "ask");
  assert.equal(seloSettings({}, [{ SELO_MODE: "auto", SELO_MERGE: "" }]).land, "auto");
  // No file holds either: the env decides, as before.
  assert.equal(seloSettings({ SELO_MERGE: "auto" }, [{}, {}, {}]).land, "auto");
});

const cliEnv = (extra) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SELO_"))), ...extra });

test("CLI: reads the user file and the project's files per file", () => {
  const home = mkdtempSync(join(tmpdir(), "selo-settings-home-"));
  const project = mkdtempSync(join(tmpdir(), "selo-settings-project-"));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ env: { SELO_COMMITS: "auto", SELO_MERGE: "auto" } }));
  mkdirSync(join(project, ".claude"));
  writeFileSync(join(project, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_MODE: "manual" } }));
  const out = spawnSync(process.execPath, [script], { cwd: project, env: cliEnv({ CLAUDE_CONFIG_DIR: home, SELO_COMMITS: "auto", SELO_MERGE: "auto", SELO_MODE: "manual" }), encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.equal(JSON.parse(out.stdout).commit, "ask");
  assert.equal(JSON.parse(out.stdout).land, "ask");
});

test("CLI: prints every key of its environment as JSON", () => {
  const env = cliEnv({
    CLAUDE_CONFIG_DIR: mkdtempSync(join(tmpdir(), "selo-settings-home-")),
    SELO_ROUTING: "on", SELO_MODE: "supervised", SELO_QUESTIONS: "business", SELO_SINGLE_COMMIT: "on", SELO_MERGE: "auto",
    SELO_WORKTREE: "always", SELO_REVIEW: "always", SELO_CODE_REVIEW: "useful", SELO_TARGET: "develop", SELO_REFLECTION: "propose",
  });
  const out = spawnSync(process.execPath, [script], { cwd: mkdtempSync(join(tmpdir(), "selo-settings-project-")), env, encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.deepEqual(JSON.parse(out.stdout), {
    routing: "on", mode: "supervised", questions: "business", singleCommit: "on", commit: "auto", land: "auto",
    worktree: "always", review: "always", codeReview: "useful", target: "develop", reflection: "propose",
  });
});
