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
