import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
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

// Selo Ops #298: the person reads the code file by file before the commit (it replaced the step-by-step mode, #273).
const argumentHint = (file) => /^argument-hint: "(.*)"$/m.exec(read(file))?.[1] ?? "";

// Selo Ops #300: an effort per role, and one asked for a review.
test("effort: the skills that take --model take --effort right after it, and no other", () => {
  for (const skill of ["review", "fastlane", "build", "pilot"]) {
    assert.ok(argumentHint(`skills/${skill}/SKILL.md`).includes("[--model {model}] [--effort {level}]"), `${skill} argument-hint`);
  }
  for (const skill of ["blueprint", "mockup", "grill", "try", "run"]) {
    assert.ok(!argumentHint(`skills/${skill}/SKILL.md`).includes("--effort"), `${skill} never takes it`);
  }
  const rules = read("reference/rules.md");
  assert.ok(rules.includes("`Effort override: {level} (asked by the person)`"));
  assert.match(rules, /--effort \{level\}[^\n]*`low`, `medium`, `high`, `xhigh`, `max`[^\n]*stops the skill before any work/);
});

test("effort: a rule or skill that passes a role's model passes its effort", () => {
  const files = ["reference", "skills"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => join(e.parentPath, e.name)));
  for (const file of files) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      // The lean preset's test in the blueprint skill reads the model, it passes none.
      for (const [, role] of line.replace("When `models.implementer` is", "").matchAll(/`models\.(\w+)`/g)) {
        assert.ok(line.includes(`\`efforts.${role}\``), `${file}: models.${role} without efforts.${role}`);
      }
    }
  }
});

// Selo Ops #297: what a commit says under its subject, a setting of the person's, for one project or all.
test("commit message style: the rules say the three styles, and the files that describe a commit's body or its report point to them", () => {
  const rules = read("reference/rules.md");
  const commits = rules.slice(rules.indexOf("## Commits\n"), rules.indexOf("## Subagents\n"));
  assert.match(commits, /\*\*The message style\*\*[^\n]*`SELO_COMMIT_MESSAGE`[^\n]*`commitMessage`/);
  for (const style of ["`detailed` (default)", "`short`", "`subject`"]) assert.ok(commits.includes(`- ${style}: `), style);
  assert.match(commits, /The `Spec:` line stays at every style/);
  for (const file of ["reference/rules-landing.md", "reference/rules-single-commit.md", "reference/rules-orchestrator.md", "skills/pilot/SKILL.md", "skills/fastlane/SKILL.md", "skills/build/SKILL.md", "skills/blueprint/SKILL.md"]) assert.match(read(file), /message style/, file);
});

// Selo Ops #309: a train's session ran a worktree's suites after a bare `cd` into it, was moved there by Claude Code, and
// left its second name unlanded although it was ready.
test("landing: the landing session never moves into a worktree, and each place that sends it to run something there says so", () => {
  const rules = read("reference/rules-landing.md");
  const session = /^- \*\*The landing session\*\*.*$/m.exec(rules)?.[0] ?? "";
  assert.match(session, /\*\*It never moves into a worktree\*\*/);
  assert.ok(session.includes("`(cd {worktree path}/{component path} && {command})`"));
  assert.match(session, /no `cd` nor `Set-Location` into a worktree, chained or alone/);
  assert.match(session, /with the Bash tool only/);
  assert.match(session, /\*\*A session that moved anyway\*\*[^\n]*which names are left and why[^\n]*`\/selo-flow:pilot land \{names left\}`/);
  const conflicts = rules.slice(rules.indexOf("## Conflicts"), rules.indexOf("## The landing"));
  assert.match(conflicts, /touched suites again[^\n]*never moving into it/);
  const pilot = read("skills/pilot/SKILL.md");
  const land = pilot.slice(pilot.indexOf("## Land"), pilot.indexOf("## Mockup step"));
  assert.match(land, /a conflict's resolution or a suite, runs there without the session ever moving into it/);
  assert.match(land, /moved anyway reports the names left and their next prompt/);
  assert.match(read("reference/rules.md"), /lone `cd \{path\}` call \(a landing session never: `rules-landing\.md`/);
});

const OPEN_MARK = 'ops.mjs guided-review {open|done} "{list file}"';

test("guided review: pilot, fastlane and build take --guided-review, before --worktree and --questions, and read its rules", () => {
  for (const skill of ["pilot", "fastlane", "build"]) {
    const file = `skills/${skill}/SKILL.md`;
    const hint = argumentHint(file);
    assert.ok(hint.includes("[--guided-review]"), `${skill} argument-hint`);
    for (const later of ["[--worktree", "[--questions"]) assert.ok(hint.indexOf("[--guided-review]") < hint.indexOf(later), `${skill}: --guided-review before ${later}`);
    const text = read(file);
    assert.ok(text.includes("`rules-guided-review.md` with ` --guided-review`"), `${skill} reads the rules`);
    assert.ok(text.includes("## Guided review\n"), `${skill} says where it sits`);
  }
  for (const skill of ["blueprint", "mockup", "review", "grill", "try"]) {
    assert.ok(!argumentHint(`skills/${skill}/SKILL.md`).includes("--guided-review"), `${skill} never takes it`);
  }
  assert.ok(read("reference/rules.md").includes("| `rules-guided-review.md` |"));
});

test("guided review: --step-by-step is gone, refused before any code with the same prompt under --guided-review", () => {
  assert.ok(!existsSync(join(root, "reference/rules-step-by-step.md")));
  assert.match(read("reference/rules.md"), /--step-by-step[^\n]*is gone[^\n]*stops before any code[^\n]*--guided-review/);
  const files = ["reference", "skills", "docs", "scripts", "templates", "agents"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.(md|mjs|json|yaml)$/.test(e.name)).map((e) => join(e.parentPath, e.name)));
  for (const file of files) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      if (/step[- ]by[- ]step|ops\.mjs step\b/i.test(line)) assert.match(line, /--step-by-step[^\n]*is gone/, file);
    }
  }
});

test("guided review: it sits after the browser test and before the commit, and implies one commit", () => {
  const rules = read("reference/rules-guided-review.md");
  assert.match(rules, /last before the commit, after selo's reviewer, the full suites, the browser test and their fixes/);
  assert.match(rules, /implies ` --single-commit`/);
  assert.match(read("reference/rules-single-commit.md"), /--guided-review/);
  const section = (skill, next) => {
    const text = read(`skills/${skill}/SKILL.md`);
    return text.slice(text.indexOf("## Guided review\n"), text.indexOf(next));
  };
  assert.match(section("fastlane", "## Autonomous mode"), /between steps 10 and 11/);
  assert.match(section("build", "## Autonomous mode"), /between steps 12 and 13/);
  assert.match(read("skills/fastlane/iterate.md"), /--guided-review/);
});

test("guided review: a review turn ends on its mark and its status, never on a question nor the footer", () => {
  const rules = read("reference/rules-guided-review.md");
  assert.ok(rules.includes(OPEN_MARK));
  assert.match(rules, /never a question nor the done footer/);
  assert.match(rules, /never fixed alone/);
  assert.match(rules, /"checks"/);
  const ops = read("reference/rules-ops.md");
  assert.ok(ops.includes(OPEN_MARK));
  assert.match(ops, /\*\*A guided-review turn\*\*[^\n]*never a question nor the footer/);
});

test("guided review: the orchestrator marks and relays the replies, its subagents never mark", () => {
  const text = read("reference/rules-orchestrator.md");
  const section = text.slice(text.indexOf("## Guided review\n"), text.indexOf("## Worktree landing"));
  assert.match(section, /word for word/);
  assert.match(section, /subagent never marks/);
});

test("guided review: ops.mjs accepts its marks, silently", () => {
  for (const mark of ["open", "done"]) {
    const r = spawnSync(process.execPath, [join(root, "scripts/ops.mjs"), "guided-review", mark, "C:/tmp/selo/guided-reviews/x.json"], { encoding: "utf8" });
    assert.equal(r.status, 0, mark);
    assert.equal(r.stdout, "", mark);
    assert.equal(r.stderr, "", mark);
  }
});

// Selo Ops #306: a branch tested in the main checkout, and the worktrees made meanwhile.
test("test queue: the correction's rules, and a worktree made during a test starts from the base branch", () => {
  const landing = read("reference/rules-landing.md");
  const section = landing.slice(landing.indexOf("## A branch under test"), landing.indexOf("## Conflicts"));
  assert.match(section, /no sync with `baseBranch`, no squash by hand, no changelog entry of its own/);
  assert.match(section, /landing\.mjs add \{root\} --base \{baseBranch\}/);
  assert.match(read("reference/rules-worktree.md"), /While the main checkout is on a branch under test\*\*[^\n]*refs\/heads\/\{baseBranch\}/);
  assert.match(read("skills/fastlane/SKILL.md"), /\*\*A branch under test\*\*/);
});

// Selo Ops #307: a guided review launched by Selo Ops on a work already committed.
const between = (file, from, to) => {
  const text = read(file);
  const start = text.indexOf(from);
  assert.ok(start >= 0, `${file}: ${from.trim()}`);
  const end = to === undefined ? -1 : text.indexOf(to, start + from.length);
  return text.slice(start, end < 0 ? undefined : end);
};

test("guided after the work: a subcommand of fastlane alone, told from a request by its list file", () => {
  assert.ok(argumentHint("skills/fastlane/SKILL.md").startsWith("{request} | guided {list file}: {message} "));
  for (const skill of ["pilot", "build", "blueprint", "mockup", "review", "grill", "try"]) {
    assert.ok(!argumentHint(`skills/${skill}/SKILL.md`).includes("guided {list file}"), `${skill} never takes it`);
  }
  const input = between("skills/fastlane/SKILL.md", "## Input\n", "## Stages\n");
  assert.match(input, /`guided \{list file\}: \{message\}`[^\n]*\*\*After the work\*\*/);
  assert.match(input, /a request that merely starts with the word « guided »/);
  assert.match(read("reference/rules.md"), /a subcommand \([^)]*`\/selo-flow:fastlane guided \{list file\}: \{message\}`/);
  assert.match(read("reference/rules.md"), /\| `rules-guided-review\.md` \|[^\n]*`fastlane guided`/);
});

test("guided after the work: the message is the person's word, with no approach, no reviewer and no size stop", () => {
  const section = between("reference/rules-guided-review.md", "## After the work\n");
  assert.match(section, /`\/selo-flow:fastlane guided \{list file\}: \{message\} \[--worktree \{name\}\] --questions none`/);
  assert.match(section, /no approach, no size stop, no `reviewer`/);
  assert.match(section, /\*\*The replies\*\*/);
  assert.match(section, /missing or unreadable[^\n]*stop before any code/);
  assert.match(section, /never on `baseBranch`/);
});

test("guided after the work: its three ends, squashed and registered again, a work of its own, nothing changed", () => {
  const section = between("reference/rules-guided-review.md", "## After the work\n");
  const same = /- \*\*Not merged\*\*[^\n]*/.exec(section)?.[0] ?? "";
  assert.match(same, /`landing\.mjs show \{worktree\}`/);
  assert.match(same, /squashed into the work's commit/);
  assert.match(same, /`landing\.mjs add`/);
  assert.match(same, /never registered[^\n]*not registered/);
  const merged = /- \*\*Merged\*\*[^\n]*/.exec(section)?.[0] ?? "";
  assert.match(merged, /new worktree/);
  assert.match(merged, /changelog entry/);
  assert.match(merged, /steps 1 and 3/);
  const none = /- \*\*Nothing changed\*\*[^\n]*/.exec(section)?.[0] ?? "";
  assert.match(none, /no commit/);
  assert.match(none, /recap line alone/);
});
