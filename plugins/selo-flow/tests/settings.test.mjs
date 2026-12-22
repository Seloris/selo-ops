import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { seloSettings } from "../scripts/settings.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "settings.mjs");

test("seloSettings: off, manual and all by default", () => {
  assert.deepEqual(seloSettings({}), { routing: "off", mode: "manual", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "ask", land: "ask" });
  assert.equal(seloSettings({ SELO_ROUTING: "on" }).routing, "on");
  assert.equal(seloSettings({ SELO_ROUTING: "auto" }).routing, "off");
});

test("seloSettings: each SELO_MODE and its derived commit and land", () => {
  assert.deepEqual(seloSettings({ SELO_MODE: "manual" }), { routing: "off", mode: "manual", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "ask", land: "ask" });
  assert.deepEqual(seloSettings({ SELO_MODE: "supervised" }), { routing: "off", mode: "supervised", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "auto", land: "ask" });
  assert.deepEqual(seloSettings({ SELO_MODE: "auto" }), { routing: "off", mode: "auto", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "auto", land: "auto" });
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
  assert.deepEqual(seloSettings({ SELO_MODE: "yes", SELO_QUESTIONS: "some", SELO_LAND: "auto", SELO_PILOT: "auto" }), { routing: "off", mode: "manual", questions: "all", singleCommit: "off", commitMessage: "detailed", commit: "ask", land: "ask" });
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

test("CLI: prints the seven keys of its environment as JSON", () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("SELO_")));
  Object.assign(env, { SELO_ROUTING: "on", SELO_MODE: "supervised", SELO_QUESTIONS: "business", SELO_SINGLE_COMMIT: "on", SELO_COMMIT_MESSAGE: "short" });
  const out = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  assert.equal(out.status, 0);
  assert.deepEqual(JSON.parse(out.stdout), { routing: "on", mode: "supervised", questions: "business", singleCommit: "on", commitMessage: "short", commit: "auto", land: "ask" });
});
