import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCitations, checkSpec, parseBlueprint, planMerge, renumberLine, specPath } from "../scripts/spec-check.mjs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addedFiles, commitWarnings, isCode, isCommit, messageOf, namedFiles, parseSpecLine, specSlug, specWarnings } from "../scripts/commit-hook.mjs";

const spec = `# Live sessions — Spec
## Functional Requirements
### List
- **FR-01** — The list shows every session.
- **FR-13** — The "waiting for you" filter includes awaiting-commit.
### Notifications
- **FR-31** — One notification per session.
- **FR-48** — One sound per notification.
## Business Rules
- **BR-23** — An empty filter shows every session.

Retired: FR-07, FR-50, BR-04
`;

test("checkSpec: a clean spec, next ids past the retired ones", () => {
  const r = checkSpec(spec, ["FR-13", "BR-23"]);
  assert.equal(r.ok, true);
  assert.equal(r.next.FR, "FR-51");
  assert.equal(r.next.BR, "BR-24");
  assert.equal(r.next.Q, "Q-01");
});

test("checkSpec: a duplicate id from two sessions, a retired id reused, a cited id missing", () => {
  assert.deepEqual(checkSpec(spec + "\n- **FR-48** — Another addition.\n").duplicates, ["FR-48"]);
  const r = checkSpec(spec.replace("FR-31", "FR-07"), ["FR-99", "FR-50"]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.retiredReused, ["FR-07"]);
  assert.deepEqual(r.missing, ["FR-99"], "a retired id may be cited: the commit retires it");
});

// The false « BR-11 duplicate id » of train 3edb41b3: two works merged the same rule twice.
test("checkSpec: the same id with the same rule text twice is no duplicate, but repeated", () => {
  const twice = checkSpec(spec + "\n- **FR-48** — One sound per notification.\n");
  assert.deepEqual([twice.duplicates, twice.repeated, twice.ok], [[], ["FR-48"], true]);
  assert.deepEqual(checkSpec(spec + "\n- **FR-48** — One sound per notification.\n- **FR-48** — Another.\n").duplicates, ["FR-48"]);
});

test("renumberLine: one pass, word boundaries, only this sheet's ids", () => {
  const map = { "FR-7": "FR-9", "FR-77": "FR-79", "FR-79": "FR-80" };
  assert.equal(renumberLine("FR-7 FR-77 FR-79 FR-770", map, "home"), "FR-9 FR-79 FR-80 FR-770");
  assert.equal(renumberLine("Spec: home +FR-7 · todo ~FR-7", map, "home"), "Spec: home +FR-9 · todo ~FR-7");
  assert.equal(renumberLine("- todo + FR-7 — X.", map, "home"), "- todo + FR-7 — X.");
  assert.equal(renumberLine("- home + FR-7 — X.", map, "home"), "- home + FR-9 — X.");
  assert.equal(renumberLine("- **FR-7** — A (`todo` FR-7, `home` FR-77).", map, "home"), "- **FR-9** — A (`todo` FR-7, `home` FR-79).");
  assert.equal(renumberLine("- **FR-7** — A (`home` FR-7).", map, "home", true), "- **FR-7** — A (`home` FR-9).", "another sheet: its bare ids are its own");
});

test("checkCitations: ids cited in a domain sheet must be defined there", () => {
  const todo = "## Business rules\n- **BR-01** — A name is required.\n- **BR-02** — Tags are lower case.\n\nRetired: BR-03\n";
  const page = "- **FR-01** — Adding a todo needs a name (`todo` BR-01, BR-02).\n- **FR-02** — Done todos sink (`todo` BR-03).\n- **FR-03** — Shared (`billing` BR-01).\nDomain: `todo`\n- **FR-04** — Plain.\n";
  const load = (slug) => (slug === "todo" ? todo : null);
  assert.deepEqual(checkCitations(page, load), [
    { slug: "todo", id: "BR-03", reason: "BR-03 is not in todo" },
    { slug: "billing", id: "BR-01", reason: "no spec billing" },
  ]);
  assert.deepEqual(checkCitations("- **FR-01** — Plain (`todo` BR-01 to BR-02).\n", load), []);
});

test("specPath", () => {
  assert.match(specPath("x/00_spec.md", "/p").replace(/\\/g, "/"), /\/p\/x\/00_spec\.md$/);
  assert.match(specPath("live-sessions", "/no-project").replace(/\\/g, "/"), /\.planning\/pages\/live-sessions\.md$/, "a slug with no file is a page");
  const root = join(fixtures, "merge");
  assert.match(specPath("todo", root).replace(/\\/g, "/"), /\.planning\/domain\/todo\.md$/);
  assert.match(specPath("home", root).replace(/\\/g, "/"), /\.planning\/pages\/home\.md$/);
});

// The prototype's todo-detail blueprint against home and todo as they were before its merge (commit b774779 of proto/blueprint-v2).
const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const read = (path) => readFileSync(join(fixtures, "merge", ".planning", path), "utf8");
const blueprint = read("blueprints/2026-10-22-todo-detail.md");
const specs = { home: read("pages/home.md"), todo: read("domain/todo.md"), "todo-detail": null };

test("planMerge: the prototype's delta, final ids, a new page, the Spec: line of its merge commit", () => {
  const bp = parseBlueprint(blueprint);
  assert.deepEqual([bp.pages, bp.domain, bp.merged], [["todo-detail", "home"], ["todo"], false]);
  const r = planMerge(blueprint, specs);
  assert.equal(r.ok, true);
  assert.deepEqual(r.create, [{ slug: "todo-detail", kind: "page" }]);
  assert.deepEqual(r.renames, []);
  assert.deepEqual(r.lines.map((l) => `${l.slug} ${l.op}${l.final ?? "Non-goal"} ${l.status}`), [
    "todo-detail +FR-01 ok", "todo-detail +FR-02 ok", "todo-detail +FR-03 ok", "todo-detail +FR-04 ok", "todo-detail +FR-05 ok",
    "todo-detail +Non-goal ok", "home +FR-18 ok", "home -Non-goal ok", "todo ~BR-03 ok",
  ]);
  assert.equal(r.specLine, "Spec: todo-detail +FR-01 +FR-02 +FR-03 +FR-04 +FR-05 · home +FR-18 · todo ~BR-03");
});

test("planMerge: another blueprint took FR-18 first, the id moves to FR-19", () => {
  const home = specs.home.replace("## Actions on a todo", "- **FR-18** — Merged by another blueprint.\n\n## Actions on a todo");
  const r = planMerge(blueprint, { ...specs, home });
  assert.equal(r.ok, true);
  assert.deepEqual(r.renames, [{ slug: "home", from: "FR-18", to: "FR-19" }]);
  assert.match(r.specLine, /· home \+FR-19 ·/);
  const two = planMerge(blueprint.replace("- home - Non-goal:", "- home + FR-19 — Another one.\n- home - Non-goal:"), { ...specs, home });
  assert.deepEqual(two.renames, [{ slug: "home", from: "FR-19", to: "FR-20" }, { slug: "home", from: "FR-18", to: "FR-19" }], "highest first: FR-18 never ends as FR-20");
});

test("planMerge: a before text changed during the build, an id gone, a merged blueprint, a bad line", () => {
  const todo = specs.todo.replace("takes the existing tag's casing", "keeps the first casing typed");
  const changed = planMerge(blueprint, { ...specs, todo });
  assert.equal(changed.ok, false);
  const br03 = changed.lines.find((l) => l.id === "BR-03");
  assert.equal(br03.status, "conflict");
  assert.match(br03.reason, /takes the existing tag's casing/);
  assert.equal(planMerge(blueprint, { ...specs, home: specs.home.replace("Editing a todo's name", "Editing a name") }).lines.find((l) => l.slug === "home" && l.op === "-").status, "conflict", "a removed non-goal must still be there");
  const gone = planMerge(blueprint, { ...specs, todo: specs.todo.replace(/^- \*\*BR-03\*\*.*$/m, "") });
  assert.equal(gone.lines.find((l) => l.id === "BR-03").status, "missing");
  const merged = planMerge(blueprint.replace("- [ ] Spec merged", "- [x] Spec merged"), specs);
  assert.deepEqual([merged.ok, merged.merged], [false, true]);
  const bad = planMerge(blueprint.replace("- home + FR-18 —", "- home adds FR-18 —"), specs);
  assert.equal(bad.lines.find((l) => l.raw?.startsWith("- home adds")).status, "invalid");
});

test("commit hook: what a commit command names", () => {
  assert.equal(isCommit('git add a.ts && git commit --only -m "feat(x): y" -- a.ts'), true);
  assert.equal(isCommit("git -C api commit -m x"), true);
  assert.equal(isCommit("git -c user.name=t -c user.email=t@t commit -m x -- a.ts"), true);
  assert.equal(isCommit("git --no-pager commit -m x"), true);
  assert.equal(isCommit('git log --grep "commit"'), false);
  assert.deepEqual(namedFiles('git commit --only -m "feat(x): y -- z" -m "Spec: x +FR-02" -- api/a.ts .planning/features/x/00_spec.md'), ["api/a.ts", ".planning/features/x/00_spec.md"]);
  assert.equal(namedFiles('git commit -m "x"'), null);
  assert.equal(isCode("api/src/a.ts"), true);
  assert.equal(isCode(".planning/features/x/00_spec.md"), false);
  assert.equal(isCode("web/CLAUDE.md"), false);
  assert.deepEqual(["package.json", "web/package-lock.json", "plugins/x/.claude-plugin/plugin.json", "src/plugin.json.ts", "tsconfig.json"].map(isCode), [false, false, false, true, true], "a version bump's metadata is not code");
  assert.deepEqual(commitWarnings('git commit --only -m "chore(x): release 1.2.0" -- package.json CHANGELOG.md', ["package.json", "CHANGELOG.md"]), [], "a release commit needs no Spec: line");
});

test("commit hook: warnings, never on a clean named commit", () => {
  const clean = 'git commit --only -m "feat(x): api — y" -m "Spec: x +FR-02" -- api/a.ts';
  assert.deepEqual(commitWarnings(clean, ["api/a.ts"]), []);
  assert.deepEqual(commitWarnings('git commit --only -m "docs(x): plan" -- .planning/x/plan.md', [".planning/x/plan.md"]), [], "no code: no Spec line needed");
  assert.match(commitWarnings('git commit -m "fix(x): y"', ["api/a.ts"]).join(), /no `Spec:` line/);
  assert.match(commitWarnings('git commit -am "fix(x): y" -m "Spec: none (refactor)"', null).join(), /git commit -a/);
  assert.match(commitWarnings('git add -A && git commit -m "x" -m "Spec: none (tooling)"', null).join(), /git add -A/);
  assert.match(commitWarnings('git commit --amend --no-edit', null).join(), /--amend/);
  assert.deepEqual(commitWarnings('git commit -m "a message about -a and --amend" -m "Spec: none (refactor)"', ["a.ts"]), [], "flags inside a message do not count");
});

test("commit hook: the files a git add before the commit stages", () => {
  assert.deepEqual(addedFiles('git add api/a.ts web/b.ts && git commit -m "feat(x): y"'), ["api/a.ts", "web/b.ts"]);
  assert.deepEqual(addedFiles('git add -N api/a.ts; git commit -m "git add z"'), ["api/a.ts"], "flags and messages do not count");
  assert.deepEqual(addedFiles('git commit -m "x"'), []);
});

test("commit hook: a spec of the commit with a duplicate id and a Spec: line citing an unknown id", async () => {
  const root = mkdtempSync(join(tmpdir(), "selo-hook-"));
  try {
    mkdirSync(join(root, ".planning", "features", "live"), { recursive: true });
    writeFileSync(join(root, ".planning", "features", "live", "00_spec.md"), spec + "\n- **FR-48** — Another addition.\n");
    const [warning, ...rest] = await specWarnings(root, 'git commit -m "feat(live): y" -m "Spec: live +FR-99"', [".planning/features/live/00_spec.md", "api/a.ts"]);
    assert.deepEqual(rest, []);
    assert.match(warning, /^spec-check live: duplicate ids FR-48; ids of the Spec: line missing from the spec FR-99 \(next free: FR-51, BR-24\)\.$/);
    assert.deepEqual(await specWarnings(root, 'git commit -m "x"', ["api/a.ts"]), [], "no spec in the commit: nothing checked");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("commit hook: the Spec: line, one group per file, pending and none", () => {
  assert.deepEqual(parseSpecLine('git commit -m "feat(x): y" -m "Spec: home +FR-18 ~FR-03 · todo ~BR-03"').groups, { home: ["FR-18", "FR-03"], todo: ["BR-03"] });
  assert.deepEqual(parseSpecLine('git commit -m "x" -m "Spec: pending (.planning/blueprints/2026-10-22-a.md)"'), { pending: ".planning/blueprints/2026-10-22-a.md", groups: {} });
  assert.equal(parseSpecLine('git commit -m "x" -m "Spec: none (refactor)"').none, true);
  assert.equal(parseSpecLine('git commit -m "x"'), null);
  assert.deepEqual([".planning/pages/home.md", ".planning/pages/web/home.md", ".planning/domain/todo.md", ".planning/features/live/00_spec.md", ".planning/blueprints/a.md"].map(specSlug), ["home", "web/home", "todo", "live", null]);
});

test("commit hook: page and domain specs checked per group, a pending blueprint missing or merged", async () => {
  const root = join(fixtures, "merge");
  const files = [".planning/pages/home.md", ".planning/domain/todo.md"];
  assert.deepEqual(await specWarnings(root, 'git commit -m "x" -m "Spec: home ~FR-03 · todo ~BR-03"', files), [], "BR-03 is checked in todo, not in home");
  assert.match((await specWarnings(root, 'git commit -m "x" -m "Spec: home +FR-99 · todo ~BR-03"', files)).join(), /^spec-check home: ids of the Spec: line missing from the spec FR-99/);
  const pending = (path) => specWarnings(root, `git commit -m "feat(a): api — b" -m "Spec: pending (${path})"`, ["api/a.ts"]);
  assert.deepEqual(await pending(".planning/blueprints/2026-10-22-todo-detail.md"), [], "an existing blueprint not merged");
  assert.match((await pending(".planning/blueprints/nope.md")).join(), /does not exist/);
  const tmp = mkdtempSync(join(tmpdir(), "selo-pending-"));
  try {
    mkdirSync(join(tmp, ".planning", "blueprints"), { recursive: true });
    writeFileSync(join(tmp, ".planning", "blueprints", "b.md"), blueprint.replace("- [ ] Spec merged", "- [x] Spec merged"));
    assert.match((await specWarnings(tmp, 'git commit -m "x" -m "Spec: pending (.planning/blueprints/b.md)"', ["api/a.ts"])).join(), /already merged/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  assert.deepEqual(commitWarnings('git commit --only -m "feat(a): api — b" -m "Spec: pending (.planning/blueprints/b.md)" -- api/a.ts', ["api/a.ts"]), [], "pending counts as a Spec: line");
});

test("commit hook: the message file of -F / --file is read with the -m texts", async () => {
  const { spawnSync } = await import("node:child_process");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const tmp = mkdtempSync(join(tmpdir(), "selo-msgfile-"));
  try {
    writeFileSync(join(tmp, "selo.yaml"), "name: x\n");
    mkdirSync(join(tmp, "sub"));
    writeFileSync(join(tmp, "body.txt"), "fix(x): y\r\n\r\nSpec: none (refactor)\r\n");
    writeFileSync(join(tmp, "sub", "my body.txt"), "fix(x): y\n\nSpec: none (refactor)\n");
    writeFileSync(join(tmp, "nospec.txt"), "fix(x): y\n");
    const run = (command) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: tmp, tool_input: { command } }), encoding: "utf8" }).stdout;
    assert.equal(run("git commit -q -F body.txt -- api/a.ts"), "", "the Spec: line of the file counts");
    assert.match(run("git commit -q -F nospec.txt -- api/a.ts"), /no `Spec:` line/);
    writeFileSync(join(tmp, "pending.txt"), "feat(x): y\n\nSpec: pending (.planning/blueprints/nope.md)\n");
    assert.match(run("git commit -F pending.txt -- api/a.ts"), /does not exist/, "the ids of the file are checked");
    assert.equal(run("git commit -F - -- api/a.ts"), "", "stdin: cannot know, no warning");
    assert.equal(run("git commit -F missing.txt -- api/a.ts"), "", "unreadable: no warning, no crash");
    assert.equal(messageOf(`git commit -Fbody.txt`, tmp).includes("Spec: none"), true);
    assert.equal(messageOf(`git commit --file body.txt`, tmp).includes("Spec: none"), true);
    assert.equal(messageOf(`git commit --file=${join(tmp, "body.txt")}`, "/elsewhere").includes("Spec: none"), true, "an absolute path");
    assert.equal(messageOf(`git -C sub commit -F "my body.txt"`, tmp).includes("Spec: none"), true, "relative to git -C");
    assert.equal(messageOf(`cd sub && git commit -qF 'my body.txt'`, tmp).includes("Spec: none"), true, "relative to a cd before it");
    assert.equal(messageOf('git commit -m "use -F body.txt" -m "x"', tmp), 'git commit -m "use -F body.txt" -m "x"', "a flag inside a message is not read");
    assert.equal(messageOf("git commit -F -", tmp), null);
    assert.equal(messageOf("git commit -F missing.txt", tmp), null);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("commit hook: a commit run in another repository (git -C, cd) gets no warning", async () => {
  const { spawnSync } = await import("node:child_process");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const tmp = mkdtempSync(join(tmpdir(), "selo-otherrepo-"));
  try {
    const proj = join(tmp, "proj");
    mkdirSync(join(proj, ".git"), { recursive: true });
    writeFileSync(join(proj, "selo.yaml"), "name: x\n");
    mkdirSync(join(tmp, "other", ".git"), { recursive: true });
    const run = (command) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: proj, tool_input: { command } }), encoding: "utf8" }).stdout;
    assert.match(run('git commit -m "x" -- api/a.ts'), /no `Spec:` line/, "in the project: warned");
    assert.equal(run('git -C ../other commit -m "x" -- api/a.ts'), "");
    assert.equal(run('cd ../other && git commit -m "x" -- api/a.ts'), "");
    assert.equal(run('cd ../missing && git commit -m "x" -- api/a.ts') !== "", true, "a folder that does not resolve: the working folder");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("spec-check CLI: next counts the sheet and the open blueprints of every worktree", async () => {
  const { spawnSync } = await import("node:child_process");
  const { realpathSync } = await import("node:fs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-next-")));
  const git = (cwd, ...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });
  try {
    const main = join(tmp, "main");
    const app = join(main, "app"); // a project below the repository's root
    mkdirSync(join(app, ".planning", "pages"), { recursive: true });
    writeFileSync(join(app, "selo.yaml"), "name: x\n");
    writeFileSync(join(app, ".planning", "pages", "home.md"), "- **FR-01** — A.\n- **BR-01** — B.\n");
    git(main, "init", "-q", "-b", "main");
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "init");
    const wt = join(tmp, "wt");
    assert.equal(git(main, "worktree", "add", "-q", wt, "-b", "wt").status, 0);
    assert.equal(git(main, "worktree", "add", "-q", join(tmp, "gone"), "-b", "gone").status, 0);
    rmSync(join(tmp, "gone"), { recursive: true, force: true }); // still listed by git: skipped
    writeFileSync(join(wt, "app", ".planning", "pages", "home.md"), "- **FR-01** — A.\n- **FR-05** — C.\n- **BR-01** — B.\n");
    const next = () => JSON.parse(spawnSync(process.execPath, [cli, "home"], { cwd: app, encoding: "utf8" }).stdout).next;
    assert.deepEqual([next().FR, next().BR], ["FR-06", "BR-02"], "the other worktree's copy");
    mkdirSync(join(wt, "app", ".planning", "blueprints"), { recursive: true });
    const bp = (lines, merged = " ") => `# B\n\n## Spec delta\n\n${lines}\n\n## Progress\n\n- [${merged}] Spec merged\n`;
    writeFileSync(join(wt, "app", ".planning", "blueprints", "a.md"), bp("- home + FR-07 — X.\n- todo + BR-09 — Y."));
    writeFileSync(join(wt, "app", ".planning", "blueprints", "b.md"), bp("- home + FR-30 — Z.", "x"));
    assert.deepEqual([next().FR, next().BR], ["FR-08", "BR-02"], "an open blueprint's + ids for this sheet; a merged one and another sheet's ids do not count");
    mkdirSync(join(app, ".planning", "blueprints"), { recursive: true });
    writeFileSync(join(app, ".planning", "blueprints", "c.md"), bp("- home + FR-40 — W."));
    const merge = JSON.parse(spawnSync(process.execPath, [cli, "--merge", join(app, ".planning", "blueprints", "c.md")], { cwd: app, encoding: "utf8" }).stdout);
    assert.deepEqual(merge.renames, [{ slug: "home", from: "FR-40", to: "FR-08" }], "--merge skips the ids other worktrees hold, not the blueprint's own");
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
