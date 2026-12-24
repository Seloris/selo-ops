import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCitations, checkSpec, MAX_READ, parseBlueprint, planMerge, readParts, renumberLine, specPath, zoneSlug, zonesOf } from "../scripts/spec-check.mjs";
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

test("readParts: a zone, rules with their indented lines, in the order asked; what is not there is said", () => {
  const sheet = "# Home\n\n## List head\n\nIntro.\n- **FR-01** — A.\n  - a detail\n- **FR-10** — Ten.\n\n## Détail\n\n- **FR-02** — B.\n\nRetired: FR-07\n";
  assert.deepEqual(readParts(sheet, ["FR-02", "FR-01"]), { text: "- **FR-02** — B.\n\n- **FR-01** — A.\n  - a detail", missing: [] });
  assert.equal(readParts(sheet, ["list-head"]).text, "## List head\n\nIntro.\n- **FR-01** — A.\n  - a detail\n- **FR-10** — Ten.");
  assert.match(readParts(sheet, ["detail"]).text, /^## Détail\n/);
  assert.deepEqual(readParts(sheet, ["FR-07", "FR-1", "BR-01", "nope"]).missing, ["FR-07: retired", "FR-1: no such rule", "BR-01: no such rule", "nope: no such zone (list-head, detail)"]);
});

test("readParts: never more than a shell shows: a long zone as its rules' first words, what is left named", () => {
  const rules = Array.from({ length: 60 }, (_, i) => `- **FR-${i + 10}** — ${"word ".repeat(200)}`);
  const sheet = `## Long\n\n${rules.join("\n")}\n\n## Short\n\n- **BR-01** — S.\n`;
  const zone = readParts(sheet, ["long", "short"]).text;
  assert.match(zone, /^## long: \d+ characters, too long for one read\. Its rules, to ask by id:\n- \*\*FR-10\*\* — word/);
  assert.equal(zone.match(/^- \*\*FR-/gm).length, 60);
  assert.match(zone, /## Short\n\n- \*\*BR-01\*\* — S\.$/);
  const many = readParts(sheet, rules.map((_, i) => `FR-${i + 10}`));
  assert.ok(many.text.length < 30_000);
  assert.match(many.text, /Left out, over one read, to ask apart: FR-\d+[^\n]* FR-69$/);
  assert.deepEqual(many.missing, []);
  assert.ok(MAX_READ < 30_000);
});

// This repository's own sheets, and Selo Ops' reading of a launch's `touches` (`session` BR-78): one grammar.
test("--read on this repository: `sessions-live#detail` and ids of `session`; its slugs are those of Selo Ops", async () => {
  const { spawnSync } = await import("node:child_process");
  const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const run = (...args) => spawnSync(process.execPath, [join(repo, "plugins", "selo-flow", "scripts", "spec-check.mjs"), ...args], { cwd: repo, encoding: "utf8" });
  const api = readFileSync(join(repo, "api", "src", "features", "sessions", "sessions.sheets.ts"), "utf8");
  const theirs = /const slugOf = \(heading: string\) => (.*);/.exec(api)[1];
  assert.ok(zoneSlug.toString().endsWith(theirs), "the same function in both");
  assert.equal(zoneSlug("Whole « Dashboard Projet »"), "whole-dashboard-projet");
  const zones = zonesOf(readFileSync(join(repo, ".planning", "pages", "sessions-live.md"), "utf8")).map((z) => z.slug);
  assert.ok(zones.includes("detail"));
  const detail = run("sessions-live#detail", "--read");
  assert.equal(detail.status, 0);
  assert.equal(detail.stdout, run("sessions-live", "--read", "detail").stdout);
  assert.match(detail.stdout, /\*\*FR-18\*\*/);
  assert.ok(detail.stdout.length < 30_000);
  const ids = run("session", "--read", "BR-41, BR-78");
  assert.deepEqual(ids.stdout.match(/^- \*\*BR-\d+\*\*/gm), ["- **BR-41**", "- **BR-78**"]);
  const wrong = run("session#nope", "--read", "BR-41");
  assert.equal(wrong.status, 1);
  assert.match(wrong.stdout, /\*\*BR-41\*\*/, "what exists is still given");
  assert.match(wrong.stderr, /nope: no such zone \(glossary, business-rules/);
  assert.equal(run("session", "--read").status, 2);
  assert.equal(run("no-such-sheet", "--read", "BR-01").status, 2);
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

test("commit hook: a git -C add counts when the commit runs in the same folder", () => {
  assert.deepEqual(addedFiles('git -C .selo add a.md && git -C .selo commit -m "x"'), ["a.md"]);
  assert.deepEqual(addedFiles('git -C .selo add a.md && git commit -m "x" -- b.js'), [], "another repository's");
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

test("spec-check CLI on a detached project: sheets, blueprints and worktrees of the companion, --merge from its home", async () => {
  const { spawnSync } = await import("node:child_process");
  const { detachedProject, detachedWorktree } = await import("./fixtures/detached.mjs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const { dir, home } = detachedProject();
  try {
    const cli$ = (cwd, ...args) => JSON.parse(spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" }).stdout);
    assert.equal(specPath("todo", join(dir, "api")), join(home, ".planning", "domain", "todo.md"));
    assert.equal(cli$(dir, "todo").next.BR, "BR-02");
    const wt = detachedWorktree(dir, "feature");
    writeFileSync(join(wt, ".selo", ".planning", "domain", "todo.md"), "- **BR-01** — A todo has a title.\n- **BR-05** — C.\n");
    assert.equal(cli$(join(dir, "api"), "todo").next.BR, "BR-06", "the companion worktree's copy counts");
    mkdirSync(join(home, ".planning", "blueprints"), { recursive: true });
    const bp = join(home, ".planning", "blueprints", "x.md");
    writeFileSync(bp, "# X\n\nPages: none · Domain: `todo`\n\n## Spec delta\n- todo + BR-02 — New.\n- todo ~ BR-01 — « A todo has a title » → « A todo has a name »\n\n## Progress\n- [ ] Spec merged\n");
    const merge = cli$(wt, "--merge", bp);
    assert.equal(merge.ok, true);
    assert.deepEqual(merge.files, { todo: ".selo/.planning/domain/todo.md" }, "paths from the checkout, as the export gives them");
    assert.deepEqual(merge.renames, [{ slug: "todo", from: "BR-02", to: "BR-06" }]);
    assert.equal(merge.specLine, "Spec: todo +BR-06 ~BR-01");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("commit hook on a detached project: no Spec: line asked of a project commit, a .selo/ path refused, the companion's commits checked", async () => {
  const { spawnSync } = await import("node:child_process");
  const { detachedProject, git } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const { dir, home } = detachedProject();
  try {
    const run = (command, cwd = dir) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout;
    assert.equal(run('git commit -m "feat: add x" -- api/index.js'), "", "the team's commit: no Spec: line asked");
    assert.equal(run('git commit -m "feat: add x" -- api/index.js', join(dir, "api")), "", "from a sub-folder too");
    const denied = JSON.parse(run('git commit -m "x" -- api/index.js .selo/selo.yaml')).hookSpecificOutput;
    assert.equal(denied.permissionDecision, "deny");
    assert.match(denied.permissionDecisionReason, /\.selo\/selo\.yaml/);
    assert.equal(JSON.parse(run('git add .selo && git commit -m "x"')).hookSpecificOutput.permissionDecision, "deny", "a git add of .selo before the commit");
    assert.equal(JSON.parse(run('git commit -a -m "x"')).hookSpecificOutput.additionalContext.includes("-a"), true, "the other warnings still hold");
    assert.match(run('git -C .selo commit -m "feat(x): y" -- tools/a.mjs'), /no `Spec:` line/, "a companion commit asks its Spec: line");
    assert.match(run('git commit -m "docs(x): y" -m "Spec: todo +BR-09" -- .planning/domain/todo.md', home), /ids of the Spec: line missing from the spec BR-09/, "checked from the home");
    assert.equal(run('git -C .selo commit -m "docs(x): y" -m "Spec: todo +BR-01" -- .planning/domain/todo.md'), "");
    writeFileSync(join(home, ".planning", "domain", "todo.md"), "- **BR-01** — A.\n- **BR-01** — B.\n");
    git(home, "add", ".planning/domain/todo.md");
    assert.match(run('git -C .selo commit -m "docs(x): y" -m "Spec: todo +BR-01"'), /duplicate ids BR-01/, "the companion's staged files");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("commit hook on a detached project: root-level selo paths, Spec:/Code: lines, .selo/ by any path form, a worktree without its companion", async () => {
  const { spawnSync } = await import("node:child_process");
  const { detachedProject, git } = await import("./fixtures/detached.mjs");
  const { seloPaths, seloLines } = await import("../scripts/commit-hook.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const { dir } = detachedProject();
  try {
    const run = (command, cwd = dir) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout;
    const denied = (command, cwd) => JSON.parse(run(command, cwd) || "{}").hookSpecificOutput?.permissionDecision === "deny";
    for (const f of [".planning/domain/todo.md", "selo.yaml", "VERSION", "selo-run.mjs"]) assert.ok(denied(`git commit -m "x" -- api/index.js ${f}`), f);
    assert.ok(!denied('git commit -m "x" -- api/VERSION api/selo.yaml'), "a component's own files of the same name are the team's");
    assert.ok(denied('git commit -m "feat: x" -m "Spec: todo +BR-01" -- api/index.js'), "a Spec: line");
    assert.ok(denied('git commit -m "feat: x" -m "Code: abc123" -- api/index.js'), "a Code: line");
    assert.ok(!denied('git commit -m "feat: the Spec: parser" -- api/index.js'), "Spec: inside a sentence is no selo line");
    const api = join(dir, "api");
    assert.ok(denied('git add -f ../.selo && git commit -m "x"', api), "../.selo from a sub-folder");
    assert.ok(denied('git commit -m "x" -- ../.selo/selo.yaml', api));
    if (process.platform === "win32") assert.ok(denied('git commit -m "x" -- .\\.selo\\selo.yaml'), ".\\.selo\\…");
    assert.ok(denied(`git commit -m "x" -- ${join(dir, ".selo", "selo.yaml").replace(/\\/g, "/")}`), "an absolute path");
    assert.deepEqual(seloPaths([join(dir, ".selo", "a"), join(dir, "api", "x"), join(dir, "..", "other")], dir), [".selo/a"]);
    assert.deepEqual(seloLines('-m "x" -m "Spec: none (y)\nCode: 1a2b"'), ["Spec:", "Code:"]);
    // A converted project (setup detached, Converting a selo project): the commit that removes its root selo files passes.
    writeFileSync(join(dir, "selo.yaml"), "name: d\n");
    writeFileSync(join(dir, "VERSION"), "1.0\n");
    mkdirSync(join(dir, ".planning", "pages"), { recursive: true });
    writeFileSync(join(dir, ".planning", "pages", "home.md"), "# Home\n");
    git(dir, "add", "selo.yaml", "VERSION", ".planning");
    git(dir, "commit", "-q", "-m", "attached");
    git(dir, "rm", "-q", "selo.yaml");
    rmSync(join(dir, ".planning"), { recursive: true });
    assert.ok(!denied('git commit -m "chore: drop selo" -- selo.yaml .planning/pages/home.md api/index.js'), "removed before: staged or gone from disk");
    assert.ok(!denied('git commit -m "chore: drop selo"'), "the staged removal alone");
    assert.ok(denied('git commit -m "chore: drop selo" -- selo.yaml VERSION'), "VERSION, still there, is refused");
    writeFileSync(join(dir, "VERSION"), "2.0\n");
    git(dir, "add", "VERSION");
    rmSync(join(dir, "VERSION"));
    assert.ok(denied('git commit -m "chore: drop selo"'), "staged modified, gone from disk: the index commits it");
    assert.ok(!denied('git commit -m "chore: drop selo" -- VERSION'), "named, gone from disk: its removal");
    git(dir, "checkout", "HEAD", "--", "VERSION");
    assert.ok(denied('git commit -m "chore: drop selo" -m "Spec: none (x)" -- selo.yaml'), "a Spec: line still refused");
    git(dir, "commit", "-q", "-m", "chore: drop selo", "--", "selo.yaml", ".planning/pages/home.md");
    // A worktree of the project whose companion was never made: still guarded.
    const wt = join(dir, ".claude", "worktrees", "bare");
    git(dir, "worktree", "add", "-q", wt, "-b", "bare", "refs/heads/main");
    assert.equal(run('git commit -m "feat: x" -- api/index.js', wt), "", "the team's commit passes");
    const reason = JSON.parse(run('git commit -m "x" -m "Spec: todo +BR-01" -- api/index.js', wt)).hookSpecificOutput.permissionDecisionReason;
    assert.match(reason, /landing\.mjs companion/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec-check CLI under planning: project (BR-41): the root's sheets, blueprints and worktrees, --merge and --renumber from the project", async () => {
  const { spawnSync } = await import("node:child_process");
  const { partialProject, detachedWorktree, git } = await import("./fixtures/detached.mjs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const { dir } = partialProject();
  try {
    const cli$ = (cwd, ...args) => JSON.parse(spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" }).stdout);
    assert.equal(specPath("todo", join(dir, "api")), join(dir, ".planning", "domain", "todo.md"));
    assert.equal(cli$(dir, "todo").next.BR, "BR-02");
    const wt = detachedWorktree(dir, "feature");
    const sheet = join(wt, ".planning", "domain", "todo.md");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-04** — Mine.\n");
    assert.equal(cli$(join(dir, "api"), "todo").next.BR, "BR-05", "the project worktree's copy counts");
    mkdirSync(join(wt, ".planning", "blueprints"), { recursive: true });
    writeFileSync(join(wt, ".planning", "blueprints", "y.md"), "# Y\n\nPages: none · Domain: `todo`\n\n## Spec delta\n- todo + BR-07 — Other.\n\n## Progress\n- [ ] Spec merged\n");
    assert.equal(cli$(dir, "todo").next.BR, "BR-08", "an open blueprint of the project's worktree counts");
    mkdirSync(join(dir, ".planning", "blueprints"), { recursive: true });
    const bp = join(dir, ".planning", "blueprints", "x.md");
    writeFileSync(bp, "# X\n\nPages: none · Domain: `todo`\n\n## Spec delta\n- todo + BR-02 — New.\n- todo ~ BR-01 — « A todo has a title » → « A todo has a name »\n\n## Progress\n- [ ] Spec merged\n");
    const merge = cli$(dir, "--merge", bp);
    assert.equal(merge.ok, true);
    assert.deepEqual(merge.files, { todo: ".planning/domain/todo.md" }, "the root's sheet");
    assert.equal(merge.specLine, "Spec: todo +BR-08 ~BR-01");
    // --renumber: in the project's repository, against its base branch main.
    rmSync(join(wt, ".planning", "blueprints"), { recursive: true });
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Mine.\n");
    git(wt, "commit", "-q", "-am", "mine");
    writeFileSync(join(dir, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n");
    git(dir, "commit", "-q", "-m", "theirs", "--", ".planning/domain/todo.md");
    git(wt, "merge", "-q", "-X", "ours", "main");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n- **BR-02** — Mine.\n");
    const r = JSON.parse(spawnSync(process.execPath, [cli, "--renumber", sheet], { cwd: wt, encoding: "utf8" }).stdout);
    assert.deepEqual([r.base, r.file, r.renumbered], ["main", ".planning/domain/todo.md", [{ from: "BR-02", to: "BR-03" }]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("commit hook under planning: project (BR-41): a project commit with the root's .planning and its Spec: line checked, selo.yaml and Code: refused, a companion .planning refused", async () => {
  const { spawnSync } = await import("node:child_process");
  const { partialProject, detachedProject, git } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const { dir, home } = partialProject();
  const full = detachedProject();
  try {
    const run = (command, cwd = dir) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout;
    const out = (command, cwd) => JSON.parse(run(command, cwd) || "{}").hookSpecificOutput ?? {};
    assert.equal(run('git commit -m "feat: x" -m "Spec: todo +BR-01" -- api/index.js .planning/domain/todo.md'), "", "the root's .planning and a Spec: line pass");
    assert.equal(run('git commit -m "feat: x" -m "Spec: pending (.planning/blueprints/none.md)" -- api/index.js').includes("does not exist"), true, "a pending blueprint checked at the root");
    assert.match(out('git commit -m "feat: x" -m "Spec: todo +BR-09" -- .planning/domain/todo.md api/index.js').additionalContext, /ids of the Spec: line missing from the spec BR-09/, "its ids checked as attached");
    assert.match(out('git commit -m "feat: x" -- api/index.js').additionalContext, /no `Spec:` line/, "the team's Spec: line asked");
    for (const f of ["selo.yaml", "VERSION", "selo-run.mjs", ".selo/selo.yaml"]) assert.equal(out(`git commit -m "x" -m "Spec: none (x)" -- api/index.js ${f}`).permissionDecision, "deny", f);
    const code = out('git commit -m "feat: x" -m "Spec: none (x)" -m "Code: abc123" -- api/index.js');
    assert.equal(code.permissionDecision, "deny");
    assert.match(code.permissionDecisionReason, /Code:/);
    assert.doesNotMatch(code.permissionDecisionReason, /Spec:/, "only the Code: line named");
    const stray = out('git -C .selo commit -m "docs(x): y" -m "Spec: none (x)" -- .planning/domain/todo.md');
    assert.equal(stray.permissionDecision, "deny", "a companion commit naming .planning/");
    assert.match(stray.permissionDecisionReason, /BR-41/);
    mkdirSync(join(home, ".planning"), { recursive: true });
    writeFileSync(join(home, ".planning", "ideas.md"), "# Ideas\n");
    git(home, "add", ".planning/ideas.md");
    assert.equal(out('git -C .selo commit -m "docs(x): y" -m "Spec: none (x)"').permissionDecision, "deny", "staged in the companion");
    git(home, "rm", "-q", "--cached", ".planning/ideas.md");
    assert.equal(out('git -C .selo commit -m "tools(x): y" -m "Spec: none (x)" -- selo.yaml').permissionDecision, undefined, "selo's own files pass");
    // A full detach is unchanged.
    assert.equal(JSON.parse(spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: full.dir, tool_input: { command: 'git commit -m "x" -- .planning/domain/todo.md' } }), encoding: "utf8" }).stdout).hookSpecificOutput.permissionDecision, "deny");
  } finally {
    for (const d of [dir, full.dir]) rmSync(d, { recursive: true, force: true });
  }
});

test("commit hook under planning: project (BR-41): a companion commit naming a folder, in a shared companion and the vault, from the project or the home", async () => {
  const { spawnSync } = await import("node:child_process");
  const { sharedProject, vaultProject, vaultWorktree, git } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  for (const kind of ["shared", "vault"]) {
    const made = kind === "shared" ? sharedProject({ planning: "project" }) : vaultProject({ planning: "project" });
    const { dir, home } = made;
    const top = made.vault ?? made.companion;
    const folder = kind === "shared" ? "d" : "Artefacts/d";
    const c = top.replace(/\\/g, "/");
    try {
      const decision = (command, cwd = dir) => JSON.parse(spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout || "{}").hookSpecificOutput ?? {};
      const refused = (command, cwd) => {
        const d = decision(command, cwd);
        return d.permissionDecision === "deny" && /BR-41/.test(d.permissionDecisionReason);
      };
      const tail = 'commit -m "tools(x): y" -m "Spec: none (x)"';
      assert.equal(decision('git commit -m "feat: x" -m "Spec: todo +BR-01" -- api/index.js .planning/domain/todo.md').permissionDecision, undefined, `${kind}: the project's own commit`);
      assert.ok(refused(`git -C ${c} ${tail} -- ${folder}/.planning/ideas.md`), `${kind}: a named file`);
      writeFileSync(join(home, "selo.yaml"), readFileSync(join(home, "selo.yaml"), "utf8") + "# edited\n");
      assert.ok(!refused(`git -C ${c} ${tail} -- ${folder}`), `${kind}: its folder, no .planning/ under it`);
      mkdirSync(join(home, ".planning"), { recursive: true });
      writeFileSync(join(home, ".planning", "ideas.md"), "# Ideas\n");
      assert.ok(!refused(`git -C ${c} ${tail} -- ${folder}`), `${kind}: an untracked file, not committed by a named folder`);
      assert.ok(refused(`git -C ${c} add ${folder} && git -C ${c} ${tail}`), `${kind}: added with its folder`);
      assert.ok(refused(`git -C ${c} add ${folder}/.planning && git -C ${c} ${tail} -- ${folder}`), `${kind}: .planning added, the folder named`);
      git(top, "add", `${folder}/.planning/ideas.md`);
      assert.ok(refused(`git -C ${c} ${tail} -- ${folder}`), `${kind}: staged, its folder named`);
      assert.ok(refused(`git ${tail} -- .`, home), `${kind}: from the home, "."`);
      if (kind === "vault") {
        // The session opened in the vault: no project around, the mode read from the home.
        assert.ok(refused(`git ${tail}`, home), "staged, from the home");
        assert.ok(refused(`git ${tail} -- .planning/ideas.md`, home), "named, from the home");
      }
      // Its removal passes: the home ends without it.
      git(top, "commit", "-q", "-m", "stray");
      git(top, "rm", "-q", `${folder}/.planning/ideas.md`);
      assert.ok(!refused(`git -C ${c} ${tail}`), `${kind}: a staged removal`);
      assert.ok(!refused(`git -C ${c} ${tail} -- ${folder}/.planning/ideas.md`), `${kind}: a named removal`);
      if (kind === "vault") {
        const wt = vaultWorktree(dir, top, "feature");
        mkdirSync(join(wt, ".selo", folder, ".planning"), { recursive: true });
        writeFileSync(join(wt, ".selo", folder, ".planning", "x.md"), "x\n");
        git(join(wt, ".selo"), "add", `${folder}/.planning/x.md`);
        assert.ok(refused(`git -C .selo ${tail} -- ${folder}`, wt), "from a worktree, its vault worktree");
      }
    } finally {
      rmSync(made.parent ?? dir, { recursive: true, force: true });
    }
  }
});

test("commit hook under planning: project (BR-41): a worktree without its companion keeps the mode of the base checkout", async () => {
  const { spawnSync } = await import("node:child_process");
  const { partialProject, sharedProject, vaultProject, git } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  for (const made of [partialProject(), sharedProject({ planning: "project" }), vaultProject({ planning: "project" })]) {
    try {
      const wt = join(made.dir, ".claude", "worktrees", "bare");
      git(made.dir, "worktree", "add", "-q", wt, "-b", "bare", "refs/heads/main");
      const decision = (command) => JSON.parse(spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: wt, tool_input: { command } }), encoding: "utf8" }).stdout || "{}").hookSpecificOutput ?? {};
      assert.deepEqual(decision('git commit -m "feat: x" -m "Spec: todo +BR-01" -- api/index.js .planning/domain/todo.md'), {}, "the team's .planning and its Spec: line pass");
      assert.match(decision('git commit -m "feat: x" -m "Spec: todo +BR-09" -- .planning/domain/todo.md').additionalContext, /missing from the spec BR-09/);
      const d = decision('git commit -m "x" -m "Spec: none (x)" -- selo.yaml');
      assert.equal(d.permissionDecision, "deny");
      assert.match(d.permissionDecisionReason, /landing\.mjs companion/);
    } finally {
      rmSync(made.parent ?? made.dir, { recursive: true, force: true });
    }
  }
});

test("spec-check CLI on a shared companion: the project's folder, its worktrees, --merge paths from the checkout", async () => {
  const { spawnSync } = await import("node:child_process");
  const { sharedProject, sharedWorktree } = await import("./fixtures/detached.mjs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const { dir, home } = sharedProject();
  try {
    const cli$ = (cwd, ...args) => JSON.parse(spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" }).stdout);
    assert.equal(specPath("todo", join(dir, "api")), join(home, ".planning", "domain", "todo.md"));
    assert.equal(cli$(dir, "todo").next.BR, "BR-02");
    const wt = sharedWorktree(dir, "feature");
    writeFileSync(join(wt, ".selo", "d", ".planning", "domain", "todo.md"), "- **BR-01** — A todo has a title.\n- **BR-05** — C.\n");
    assert.equal(cli$(join(dir, "api"), "todo").next.BR, "BR-06", "the companion worktree's copy of the folder counts");
    mkdirSync(join(home, ".planning", "blueprints"), { recursive: true });
    const bp = join(home, ".planning", "blueprints", "x.md");
    writeFileSync(bp, "# X\n\nPages: none · Domain: `todo`\n\n## Spec delta\n- todo + BR-02 — New.\n\n## Progress\n- [ ] Spec merged\n");
    const merge = cli$(wt, "--merge", bp);
    assert.deepEqual(merge.files, { todo: ".selo/d/.planning/domain/todo.md" });
    assert.equal(merge.specLine, "Spec: todo +BR-06");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec-check --renumber in a shared companion's worktree: against the project's branch {folder}/main", async () => {
  const { spawnSync } = await import("node:child_process");
  const { sharedProject, sharedWorktree, git } = await import("./fixtures/detached.mjs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const { dir, home, companion } = sharedProject();
  try {
    const wt = sharedWorktree(dir, "feature");
    const sheet = join(wt, ".selo", "d", ".planning", "domain", "todo.md");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Mine.\n");
    git(join(wt, ".selo"), "commit", "-q", "-am", "mine");
    writeFileSync(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n");
    git(companion, "commit", "-q", "-am", "theirs");
    git(join(wt, ".selo"), "merge", "-q", "-X", "ours", "d/main");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n- **BR-02** — Mine.\n");
    const out = spawnSync(process.execPath, [cli, "--renumber", sheet], { cwd: wt, encoding: "utf8" });
    const r = JSON.parse(out.stdout);
    assert.deepEqual([r.base, r.file, r.renumbered], ["d/main", "d/.planning/domain/todo.md", [{ from: "BR-02", to: "BR-03" }]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("commit hook on a shared companion: a companion commit stays in the project's folder (BR-29), checked from it", async () => {
  const { spawnSync } = await import("node:child_process");
  const { sharedProject, git } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const { dir, home, companion } = sharedProject();
  try {
    const run = (command, cwd = dir) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout;
    const decision = (command, cwd) => JSON.parse(run(command, cwd) || "{}").hookSpecificOutput;
    assert.equal(run('git -C .selo commit -m "docs(x): y" -m "Spec: todo +BR-01" -- d/.planning/domain/todo.md'), "", "its folder: passes");
    const out = decision('git -C .selo commit -m "docs(x): y" -m "Spec: none (x)" -- d/.planning/ideas.md other/selo.yaml');
    assert.equal(out.permissionDecision, "deny");
    assert.match(out.permissionDecisionReason, /folder `d\/` only .*other\/selo\.yaml/);
    assert.equal(decision('git add README.md && git commit -m "x" -m "Spec: none (x)"', companion).permissionDecision, "deny", "a git add outside it, from .selo/");
    assert.equal(decision('git commit -m "x" -m "Spec: none (x)" -- ../other/a.md', home).permissionDecision, "deny", "from the folder, ../other");
    writeFileSync(join(companion, "top.md"), "x\n");
    git(companion, "add", "top.md");
    assert.match(decision('git -C .selo commit -m "x" -m "Spec: none (x)"').permissionDecisionReason, /top\.md/, "a staged path outside it");
    git(companion, "rm", "-q", "--cached", "top.md");
    assert.match(run('git -C .selo commit -m "docs(x): y" -m "Spec: todo +BR-09" -- d/.planning/domain/todo.md'), /ids of the Spec: line missing from the spec BR-09/, "spec checks read the folder");
    assert.match(run('git -C .selo commit -m "feat(x): y" -- d/tools/a.mjs'), /no `Spec:` line/);
    assert.equal(decision('git commit -m "x" -- api/index.js .selo/d/selo.yaml').permissionDecision, "deny", "the project's own commit still refuses .selo/");
    assert.equal(run('git commit -m "feat: add x" -- api/index.js'), "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("spec-check CLI on a home in the vault: the home from the checkout, the vault's worktrees, --merge paths, --renumber against the vault's branch", async () => {
  const { spawnSync } = await import("node:child_process");
  const { vaultProject, vaultWorktree, git } = await import("./fixtures/detached.mjs");
  const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "spec-check.mjs");
  const { parent, dir, vault, home } = vaultProject();
  try {
    const cli$ = (cwd, ...args) => JSON.parse(spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" }).stdout);
    assert.equal(specPath("todo", join(dir, "api")), join(home, ".planning", "domain", "todo.md"));
    assert.equal(cli$(dir, "todo").next.BR, "BR-02");
    const wt = vaultWorktree(dir, vault, "feature");
    const sheet = join(wt, ".selo", "Artefacts", "d", ".planning", "domain", "todo.md");
    writeFileSync(sheet, "- **BR-01** — A todo has a title.\n- **BR-05** — C.\n");
    assert.equal(cli$(join(dir, "api"), "todo").next.BR, "BR-06", "the vault worktree's copy of the folder counts");
    mkdirSync(join(home, ".planning", "blueprints"), { recursive: true });
    const bp = join(home, ".planning", "blueprints", "x.md");
    writeFileSync(bp, "# X\n\nPages: none · Domain: `todo`\n\n## Spec delta\n- todo + BR-02 — New.\n\n## Progress\n- [ ] Spec merged\n");
    assert.deepEqual(cli$(wt, "--merge", bp).files, { todo: ".selo/Artefacts/d/.planning/domain/todo.md" });
    const base = cli$(dir, "--merge", bp);
    assert.deepEqual(base.files, { todo: join(home, ".planning", "domain", "todo.md").replace(/\\/g, "/") }, "outside the checkout: absolute");
    assert.equal(base.specLine, "Spec: todo +BR-06");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Mine.\n");
    git(join(wt, ".selo"), "commit", "-q", "-am", "mine");
    writeFileSync(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n");
    git(vault, "commit", "-q", "-am", "theirs");
    git(join(wt, ".selo"), "merge", "-q", "-X", "ours", "main");
    writeFileSync(sheet, "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Theirs.\n- **BR-02** — Mine.\n");
    const r = cli$(wt, "--renumber", sheet);
    assert.deepEqual([r.base, r.file, r.renumbered], ["main", "Artefacts/d/.planning/domain/todo.md", [{ from: "BR-02", to: "BR-03" }]]);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("commit hook on a home in the vault: a vault commit from the project's session stays in Artefacts/{folder} (BR-29), LifeOS and another project refused", async () => {
  const { spawnSync } = await import("node:child_process");
  const { vaultProject, vaultWorktree } = await import("./fixtures/detached.mjs");
  const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "commit-hook.mjs");
  const { parent, dir, vault, home } = vaultProject();
  try {
    const run = (command, cwd = dir) => spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd, tool_input: { command } }), encoding: "utf8" }).stdout;
    const decision = (command, cwd) => JSON.parse(run(command, cwd) || "{}").hookSpecificOutput;
    const v = vault.replace(/\\/g, "/");
    assert.equal(run(`git -C ${v} commit -m "docs(x): y" -m "Spec: todo +BR-01" -- Artefacts/d/.planning/domain/todo.md`), "", "its folder: passes");
    const lifeos = decision(`git -C ${v} commit -m "docs(x): y" -m "Spec: none (x)" -- Artefacts/d/.planning/ideas.md Daily/note.md`);
    assert.equal(lifeos.permissionDecision, "deny");
    assert.match(lifeos.permissionDecisionReason, /folder `Artefacts\/d\/` only .*Daily\/note\.md.*git -C .*vault commit --only/);
    assert.match(decision(`git -C ${v} commit -m "x" -m "Spec: none (x)" -- Artefacts/other/selo.yaml`).permissionDecisionReason, /Artefacts\/other\/selo\.yaml/, "another project's folder");
    assert.match(run(`git -C ${v} commit -m "docs(x): y" -m "Spec: todo +BR-09" -- Artefacts/d/.planning/domain/todo.md`), /ids of the Spec: line missing from the spec BR-09/, "spec checks read the folder");
    assert.equal(run(`git -C ${v} commit -m "x" -- Daily/note.md`, parent), "", "the vault outside a project's session: none of selo's");
    const h = `${v}/Artefacts/d`;
    assert.equal(decision(`git -C ${h} commit -m "x" -m "Spec: none (x)" -- ../../Daily/note.md`).permissionDecision, "deny", "-C the home, a ../ path");
    assert.equal(decision(`git commit -m "x" -m "Spec: none (x)" -- ../../Daily/note.md`, home).permissionDecision, "deny", "a session in the home, a ../ path");
    assert.equal(decision(`git commit -m "x" -m "Spec: none (x)" -- ../other/selo.yaml`, home).permissionDecision, "deny", "a session in the home, another project");
    assert.equal(run(`git commit -m "docs(x): y" -m "Spec: todo +BR-01" -- .planning/domain/todo.md`, home), "", "a session in the home, its own files");
    assert.equal(decision('git commit -m "x" -m "Spec: none (x)" -- api/index.js').permissionDecision, "deny", "the project's own commit refuses a Spec: line");
    const wt = vaultWorktree(dir, vault, "feature");
    assert.equal(decision('git -C .selo commit -m "x" -m "Spec: none (x)" -- Daily/note.md', wt).permissionDecision, "deny", "from a worktree, its vault worktree");
    assert.equal(run('git -C .selo commit -m "docs(x): y" -m "Spec: todo +BR-01" -- Artefacts/d/.planning/domain/todo.md', wt), "");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
