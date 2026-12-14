import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// Selo Ops #259: Selo Ops reads the reflection block of `reflect`; its example is the contract.
test("reflect: its argument-hint, its cheatsheet line and its reflection block's keys", () => {
  const skill = read("skills/reflect/SKILL.md");
  assert.match(skill, /^argument-hint: "\{work\} \{blocking points\}"$/m);
  assert.ok(read("docs/cheatsheet.md").includes("/selo-flow:reflect {work} {blocking points}"));
  const block = JSON.parse(skill.match(/```reflection\n(.+)\n```/)[1]);
  assert.deepEqual(Object.keys(block), ["work", "retro", "commit", "blockers", "done", "proposals"]);
  assert.deepEqual(Object.keys(block.blockers[0]), ["what", "cause"]);
  assert.deepEqual(Object.keys(block.done[0]), ["destination", "file", "text"]);
  assert.deepEqual(Object.keys(block.proposals[0]), ["scope", "file", "title", "text", "change"]);
  assert.match(block.retro, /^\.planning\/retros\/\d{4}-\d{2}-\d{2}-[\w-]+\.md$/);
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
