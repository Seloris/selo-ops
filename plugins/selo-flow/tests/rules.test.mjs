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
  const rules = read("reference/rules-lanes.md");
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
  const rules = read("reference/rules-commits.md");
  const commits = rules.slice(rules.indexOf("## Commits\n"), rules.indexOf("## The `Spec:` line\n"));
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
  // The wrapper is allowed by the settings, a subshell by none of them.
  assert.match(session, /quiet\.mjs "cd \{worktree path\}\/\{component path\} && \{command\}"`[^\n]*`\(cd \{worktree path\}\/\{component path\} && \{command\}\)`/);
  assert.match(session, /no `cd` nor `Set-Location` into a worktree, chained or alone/);
  assert.match(session, /with the Bash tool only/);
  assert.match(session, /\*\*A session that moved anyway\*\*[^\n]*which names are left and why[^\n]*`\/selo-flow:pilot land \{names left\}`/);
  const conflicts = rules.slice(rules.indexOf("## Conflicts"), rules.indexOf("## The landing"));
  assert.match(conflicts, /touched suites again[^\n]*never moving into it/);
  const pilot = read("skills/pilot/SKILL.md");
  const land = pilot.slice(pilot.indexOf("## Land"), pilot.indexOf("## Mockup step"));
  assert.match(land, /a conflict's resolution or a suite, runs there without the session ever moving into it/);
  assert.match(land, /moved anyway reports the names left and their next prompt/);
  assert.match(read("reference/rules.md"), /quiet\.mjs "cd \{path\} && \{command\}"`[^\n]*`\(cd \{path\} && \{command\}\)`[^\n]*\(a landing session: `rules-landing\.md`, \*\*Who lands\*\*\)/);
});

// Selo Ops #314: 5,278 chained commands ran in worktrees while the rules said they were refused; only git on another checkout is.
test("worktree commands: git never aims at another checkout, and no file forbids a chain, a loop or a heredoc", () => {
  const rules = read("reference/rules.md");
  assert.match(rules, /\*\*In a worktree, git never aims at another checkout:\*\*[^\n]*`git show \{baseBranch\}:\{path\}`/);
  assert.match(read("reference/rules-worktree.md"), /Git never aims at another checkout \(`rules\.md`, \*\*Writing code\*\*\)/);
  assert.match(read("agents/runner.md"), /quiet\.mjs "cd \{path\} && \{command\}"`[^\n]*`\(cd \{path\} && \{command\}\)`[^\n]*git never aims at another checkout/);
  const files = ["reference", "skills", "agents"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => join(e.parentPath, e.name)));
  for (const file of files) assert.doesNotMatch(readFileSync(file, "utf8"), /one (simple )?command per call|no `cd … &&`|no heredoc|lone `cd/, file);
});

test("lane choice: the explorer returns facts, the orchestrator sizes the work and places it", () => {
  const lane = between("reference/rules-orchestrator.md", "## Lane choice\n", "## Business questions\n");
  assert.match(lane, /It never sizes the work nor names a lane: the orchestrator estimates the lines/);
  assert.doesNotMatch(lane, /any new page or entity, the estimated lines of code/);
});

test("changelog: the project owns its language, its kinds and its headings", () => {
  const changelog = between("reference/rules-changelog.md", "## The changelog\n");
  assert.match(changelog, /\*\*The project owns its language and its headings:\*\*[^\n]*`CLAUDE\.md`[^\n]*defaults of a project that says nothing/);
});

test("permissions: the template lets the guided review's mark through, and still denies every git push", () => {
  const { allow, deny } = JSON.parse(read("templates/settings.json")).permissions;
  assert.ok(allow.includes("Bash(node *scripts/ops.mjs* guided-review *)"));
  assert.deepEqual(deny, ["Bash", "PowerShell"].flatMap((tool) => [`${tool}(git push:*)`, `${tool}(git -C * push*)`, `${tool}(git -c * push*)`]));
});

// Selo Ops #316: `lend --agreed` says that the person agreed; an allowed `instance.mjs*` let an agent say it alone.
test("one instance: the settings allow what harms nobody, and ask the person for lend", () => {
  const { allow, ask } = JSON.parse(read("templates/settings.json")).permissions;
  assert.deepEqual(allow.filter((r) => r.includes("instance")), ["status", "claim", "release"].map((c) => `Bash(node *scripts/instance.mjs* ${c})`));
  assert.deepEqual(ask, ["Bash", "PowerShell"].map((tool) => `${tool}(*instance.mjs* lend*)`));
  for (const file of ["skills/setup/update.md", "skills/setup/detached.md"]) assert.match(read(file), /`permissions`[^\n]{0,20}\(`allow`, `ask`, `deny`\)/, file);
});

test("one instance: the lead claims, never a subagent; only the person's own answer lends", () => {
  const rules = between("reference/rules-run.md", "## The one instance\n", "## The browser test\n");
  assert.match(rules, /\*\*Who asks:\*\* the session that leads the work[^\n]*never a subagent/);
  for (const action of ["given", "waiting", "held"]) assert.ok(rules.includes(`- **\`${action}\``), action);
  assert.match(rules, /`lend --agreed` runs only after their own answer, in this session, to that question naming who holds the instance: never under ` --questions none`, never by a subagent, never on a report, a prompt or another agent's message/);
  assert.match(read("agents/tester.md"), /never run `instance\.mjs`/);
  const pointers = ["skills/try/SKILL.md", "skills/build/end.md", "skills/fastlane/SKILL.md", "reference/rules-orchestrator.md", "reference/rules-under-test.md", "reference/rules-guided-review.md", "reference/rules-ops.md", "reference/rules.md"];
  for (const file of pointers) assert.ok(read(file).includes("`rules-run.md`, **The one instance**"), file);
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
  assert.match(read("reference/rules-lanes.md"), /--step-by-step[^\n]*is gone[^\n]*stops before any code[^\n]*--guided-review/);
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
  const section = between("reference/rules-under-test.md", "## A branch under test\n");
  assert.match(section, /no sync with `baseBranch`, no squash by hand, no changelog entry of its own/);
  assert.match(section, /landing\.mjs add \{root\} --base \{baseBranch\}/);
  assert.match(read("reference/rules-worktree.md"), /While the main checkout is on a branch under test\*\*[^\n]*refs\/heads\/\{baseBranch\}/);
  assert.match(read("skills/fastlane/SKILL.md"), /In the main checkout on a branch under test: `rules-under-test\.md`/);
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
  assert.match(read("reference/rules-lanes.md"), /a subcommand \([^)]*`\/selo-flow:fastlane guided \{list file\}: \{message\}`/);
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

// Selo Ops #314: rules.md had grown over the shell's output limit, so 145 agents got a preview in its place.
const markdown = (...dirs) =>
  dirs.flatMap((dir) => readdirSync(join(root, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => join(e.parentPath, e.name)));

test("size: no reference file nor skill file over 25,000 characters, so that each is read whole", () => {
  for (const file of markdown("reference", "skills")) {
    const { length } = readFileSync(file, "utf8");
    assert.ok(length <= 25_000, `${file}: ${length}`);
  }
});

test("pointers: every rules file named exists, is listed in rules.md, and holds the label or heading named after it", () => {
  const core = read("reference/rules.md");
  for (const name of readdirSync(join(root, "reference")).filter((f) => f.startsWith("rules-"))) assert.ok(core.includes(`| \`${name}\` |`), `${name} in rules.md's table`);
  const named = [...markdown("reference", "skills", "agents", "docs", "templates"), join(root, "README.md")];
  let labels = 0;
  for (const file of named) {
    const text = readFileSync(file, "utf8");
    for (const [, name] of text.matchAll(/(?<![\w-])(rules(?:-[a-z-]+)?\.md)/g)) assert.ok(existsSync(join(root, "reference", name)), `${file}: ${name}`);
    for (const [, path] of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/((?:reference|skills)\/[\w./-]+\.md)/g)) assert.ok(existsSync(join(root, path)), `${file}: ${path}`);
    // `rules-x.md`, **Label** · `rules-x.md` **Label** · `rules-x.md` (**Label**, **Other**)
    for (const [, name, list] of text.matchAll(/`(?:reference\/)?(rules(?:-[a-z-]+)?\.md)`,? \(?(\*\*[^*\n]+\*\*(?:, \*\*[^*\n]+\*\*)*)/g)) {
      const target = read(`reference/${name}`);
      for (const [, label] of list.matchAll(/\*\*([^*]+)\*\*/g)) {
        const at = label.replace(/[.:]$/, "");
        labels += 1;
        assert.ok(target.includes(`**${at}`) || target.split("\n").some((line) => /^#+ /.test(line) && line.includes(at)), `${file}: ${name} has no « ${at} »`);
      }
    }
  }
  assert.ok(labels > 100, `${labels} labels read`);
});

test("build: a stage reads the skill alone, the end of the work is its own file", () => {
  const skill = read("skills/build/SKILL.md");
  assert.ok(skill.includes("${CLAUDE_PLUGIN_ROOT}/skills/build/end.md"));
  const end = read("skills/build/end.md");
  for (const step of ["9. **Review.**", "10. **Full suites:**", "11. **Browser test**", "12. **Integration tests**", "13. **Merge the spec delta**"]) {
    assert.ok(end.includes(`\n${step}`), step);
    assert.ok(!skill.includes(`\n${step}`), `${step} in end.md alone`);
  }
});

// Selo Ops #314: a step's agent started on general-purpose, every tool and skill of the session loaded.
const AGENT_FILES = readdirSync(join(root, "agents")).filter((f) => f.endsWith(".md"));
const frontField = (file, field) => new RegExp(`^${field}: "?(.*?)"?$`, "m").exec(read(`agents/${file}`).split("\n---")[0])?.[1] ?? null;

test("agents: a description under 150 characters each, since every session loads them all", () => {
  assert.deepEqual(AGENT_FILES, ["implementer.md", "planner.md", "reviewer.md", "runner.md", "tester.md"]);
  for (const file of AGENT_FILES) assert.ok(frontField(file, "description").length < 150, file);
});

test("agents: the implementer, the planner and the tester hold what their skills ask of them, and no more", () => {
  const tools = (file) => frontField(file, "tools").split(", ");
  for (const file of ["implementer.md", "planner.md"]) {
    for (const tool of ["Read", "Edit", "Write", "Grep", "Glob", "Bash", "Agent", "ToolSearch"]) assert.ok(tools(file).includes(tool), `${file}: ${tool}`);
  }
  for (const tool of ["Bash", "ToolSearch", "Monitor", "TaskStop", "mcp__claude-in-chrome__*", "mcp__Claude_Browser__*"]) assert.ok(tools("tester.md").includes(tool), tool);
  for (const tool of ["Edit", "Write", "Agent"]) assert.ok(!tools("tester.md").includes(tool), `tester: ${tool}`);
  // The skills' listing and PowerShell's description are a third of a first request.
  for (const file of ["implementer.md", "planner.md", "tester.md"]) for (const tool of ["Skill", "PowerShell"]) assert.ok(!tools(file).includes(tool), `${file}: ${tool}`);
});

test("a browser test without the extension: the tester, its skill and the settings lead to browser.mjs", () => {
  for (const file of ["agents/tester.md", "skills/try/SKILL.md", "reference/rules-run.md"]) assert.match(read(file), /scripts\/browser\.mjs/, file);
  for (const file of ["agents/tester.md", "skills/try/SKILL.md"]) assert.match(read(file), /\*\*Without the extension\*\*/, file);
  assert.ok(JSON.parse(read("templates/settings.json")).permissions.allow.includes("Bash(node *scripts/browser.mjs *)"));
});

test("agents: the core rules in a body are rules.md's, word for word: copy a change of rules.md there", () => {
  const block = (file) => {
    const [, after] = read(`agents/${file}`).split(/^<!-- reference\/rules\.md, .*-->\n/m);
    assert.ok(after, file);
    return after.trim();
  };
  const rules = read("reference/rules.md");
  const core = rules.slice(rules.indexOf("Every skill reads"), rules.indexOf("## End of turn")).trim();
  for (const file of ["implementer.md", "planner.md"]) assert.equal(block(file), core, file);
  const lines = new Set(core.split("\n"));
  for (const line of block("tester.md").split("\n")) assert.ok(lines.has(line), `tester.md: ${line.slice(0, 80)}`);
  assert.ok(block("tester.md").includes("**Never push.**"));
});

test("agents: a step, a blueprint and a browser test each start their own agent, a mockup general-purpose", () => {
  const pipeline = between("reference/rules-orchestrator.md", "## Pipeline\n", "### Fastlane");
  assert.match(pipeline, /`selo-flow:implementer`[^\n]*`selo-flow:planner`/);
  assert.match(between("reference/rules-orchestrator.md", "## Mockup step\n", "## Prerequisites"), /`general-purpose`/);
  assert.match(between("reference/rules-run.md", "## The browser test\n"), /`selo-flow:tester` on `models\.tester` and `efforts\.tester`/);
});

// Selo Ops #314: the finish run did everything in series, 13 to 19 min, on up to five full suites a blueprint.
test("checks: the review, the full suites and the browser test start in one message, the base branch merged first", () => {
  const checks = between("reference/rules-orchestrator.md", "**The checks.**", "**The fix run**");
  assert.match(checks, /in ONE message, each `run_in_background: false`/);
  for (const name of ["`reviewer`", "`runner · full suites`", "`tester · {front} try`"]) assert.ok(checks.includes(name), name);
  assert.match(checks, /one review per work/);
  const before = between("reference/rules-worktree.md", "## The base branch before the checks\n", "## Choosing the checkout");
  assert.match(before, /never merged over uncommitted/);
  assert.match(before, /Not with ` --guided-review`/);
  for (const file of ["skills/build/end.md", "skills/fastlane/SKILL.md"]) {
    assert.match(read(file), /start together[^\n]*in ONE message, each `run_in_background: false`/, file);
    assert.match(read(file), /No fix before all three are back|no fix before all three are back/, file);
  }
});

test("checks: the fix run is fresh unless its agent is recent and small, and gets the three reports", () => {
  const fix = between("reference/rules-orchestrator.md", "**The fix run**", "### Fastlane");
  assert.match(fix, /unless the last one both ended under 5 minutes ago[^\n]*under 60,000 tokens/);
  assert.match(fix, /only the suites of the components changed since/);
  for (const skill of ["build", "fastlane"]) assert.ok(argumentHint(`skills/${skill}/SKILL.md`).includes("[--review {findings | none}] [--browser {gaps | none}] [--suites {failures | none}]"), skill);
});

test("checks: no file says that a step's subagent has no Agent tool", () => {
  for (const file of markdown("reference", "skills", "agents")) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /subagents? (?:has|have) no Agent tool|Without the Agent tool\*{0,2} \(a subagent/i, file);
  }
});

test("finish: a build and a fastlane end in their worktree by landing.mjs finish, which never lands", () => {
  const landing = between("reference/rules-landing.md", "**In one call.**", "1. **Sync.**");
  assert.match(landing, /landing\.mjs finish \{worktree path\} --message \{file\}[^\n]*never lands/);
  assert.match(landing, /the full suites of the touched components green/);
  assert.match(landing, /a `conflict` or `missing` line is yours/);
  for (const file of ["skills/build/end.md", "skills/fastlane/SKILL.md"]) assert.ok(read(file).includes("landing.mjs finish . "), file);
});

// Selo Ops #314: 40 % of what a blueprint's agents read had been read by an earlier one of the same work.
test("blueprint: a stage names the files to open and the pattern to follow, and leaves a handover of ten lines at most", () => {
  const rules = read("reference/rules-blueprint.md");
  assert.match(rules, /\*\*A stage says where to start:\*\*[^\n]*`Open: \{the files to open first\}\. Follow: \{the file whose pattern it copies\}\.`/);
  assert.match(rules, /\*\*The handover\.\*\*[^\n]*`## Handover`[^\n]*ten lines at most, replacing the one it found/);
  assert.match(read("templates/planning/blueprint.md"), /^ {3}- Open: `\{file\}`[^\n]*Follow: /m);
  assert.match(read("skills/blueprint/SKILL.md"), /its `Open:` and `Follow:` line/);
  assert.match(read("skills/build/SKILL.md"), /from its `Open:` and `Follow:` files and the \*\*Handover\*\*/);
});
