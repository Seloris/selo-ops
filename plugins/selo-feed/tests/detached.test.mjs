import "./long-temp.mjs";
// The export of a detached project (selo-flow's rules-detached.md): its selo files live in `.selo/`, a
// repository of its own nested in the checkout and left out by `.git/info/exclude`. Paths stay relative to the checkout
// (`.selo/.planning/…`), git about selo's files runs in the companion.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { parsePrompt, rootKey, rootOf, scanProject, sheetOf } from "../scripts/ops.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "ops.mjs");
const NAME = "2026-10-21-due-date";
const BP = `.selo/.planning/blueprints/${NAME}.md`;
const blueprint = (progress = "- [ ] Stage 1 — api\n- [ ] Review\n- [ ] Spec merged") => `# Due dates

Pages: \`home\` · Domain: \`todo\` · Components: \`api\`

## Spec delta
- home + FR-03 — A todo shows its due date.

## Stages
1. api — \`feat(due-date): api — optional due date\`

## Progress
${progress}
`;

const gitIn = (cwd) => (...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

// The project's repository (no selo file, the team's own CLAUDE.md) and its companion `.selo/`, the blueprint committed there.
const detached = () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-feed-detached-")));
  const home = join(dir, ".selo");
  const g = gitIn(dir);
  g("init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  write(join(dir, "CLAUDE.md"), "# The team's project\n");
  g("add", ".");
  g("commit", "-q", "-m", "init");
  mkdirSync(home);
  const h = gitIn(home);
  h("init", "-q", "-b", "main");
  write(join(home, "selo.yaml"), "name: d\ncomponents:\n  - {name: api, path: api}\n");
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: b\n```\n");
  write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n");
  write(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n- **BR-01** — a todo has a title\n");
  write(join(home, ".planning", "blueprints", `${NAME}.md`), blueprint());
  write(join(home, ".planning", "mockups", "2026-10-20-list.html"), '<html><head><title>List</title><meta name="selo:mockup" content="validated"></head></html>');
  h("add", ".");
  h("commit", "-q", "-m", "docs(due-date): blueprint");
  return { dir, home, g, h };
};

const hook = (env, input) => execFileSync(process.execPath, [script, "hook"], { input: JSON.stringify(input), env: { ...process.env, SELO_OPS_DIR: env }, encoding: "utf8" });

test("a detached root is a selo root, from its checkout or from inside its .selo/", () => {
  const { dir, home } = detached();
  assert.deepEqual(rootOf(dir), { root: dir, selo: true });
  assert.deepEqual(rootOf(join(home, ".planning")), { root: dir, selo: true });
});

test("sheetOf reads a page under .selo/ as a page", () => {
  const s = sheetOf(".selo/.planning/pages/home.md", "# Home\n\nRoute: `/`\n");
  assert.equal(s.kind, "page");
  assert.equal(s.slug, "home");
  assert.equal(s.file, ".selo/.planning/pages/home.md");
});

test("scanProject exports a detached root: its manifest, blueprints, sheets and mockups read in the companion", () => {
  const { dir, home, h } = detached();
  // A draft: untracked in the companion (the project's git never sees .selo/).
  write(join(home, ".planning", "blueprints", "2026-10-22-draft.md"), blueprint().replace("# Due dates", "# Draft"));
  write(join(home, ".planning", "mockups", "2026-10-23-new.html"), "<html><head><title>New</title></head></html>");
  write(join(home, ".planning", "domain", "todo.md"), "# Todo\n\n- **BR-01** — a todo has a title\n- **BR-02** — and a date\n");
  const p = scanProject(dir);
  assert.equal(p.error, null);
  assert.equal(p.detached, true);
  assert.equal(p.manifest.name, "d");
  assert.equal(p.branch, "main");
  const bp = p.blueprints.find((b) => b.name === NAME);
  assert.equal(bp.file, BP);
  assert.equal(bp.state, "ready");
  assert.equal(bp.next.prompt, `/selo-flow:build ${BP}`);
  assert.equal(p.blueprints.find((b) => b.name === "2026-10-22-draft").state, "draft");
  const home_ = p.sheets.find((s) => s.slug === "home");
  assert.equal(home_.kind, "page");
  assert.equal(home_.file, ".selo/.planning/pages/home.md");
  assert.equal(home_.lastCommit.subject, "docs(due-date): blueprint");
  assert.deepEqual(home_.openBlueprints, [NAME, "2026-10-22-draft"].sort().reverse());
  assert.deepEqual(p.mockups.map((m) => [m.file, m.committed]), [[".selo/.planning/mockups/2026-10-20-list.html", true], [".selo/.planning/mockups/2026-10-23-new.html", false]]);
  // The checkout's uncommitted files: the companion's count too (draft, mockup, todo.md).
  assert.equal(p.changedCount, 3);
  // A stage committed in the companion gives the stage its sha.
  h("add", ".");
  h("commit", "-q", "-m", "feat(due-date): api — optional due date", "-m", "Spec: pending (.planning/blueprints/2026-10-21-due-date.md)\n\nCode: abc1234");
  const sha = h("log", "-1", "--format=%h").trim();
  const after = scanProject(dir);
  assert.equal(after.blueprints.find((b) => b.name === NAME).stages[0].sha, sha);
  assert.equal(after.changedCount, 0);
});

test("a selo worktree of a detached project is exported from its own .selo/ worktree", () => {
  const { dir, g, h } = detached();
  const wt = join(dir, ".claude", "worktrees", "w");
  g("worktree", "add", "-q", wt, "-b", "w");
  h("worktree", "add", "-q", join(wt, ".selo"), "-b", "w");
  write(join(wt, ".selo", ".planning", "blueprints", "2026-10-24-in-wt.md"), blueprint().replace("# Due dates", "# In wt"));
  const p = scanProject(wt);
  assert.equal(p.error, null);
  assert.equal(p.branch, "w");
  assert.equal(p.blueprints.find((b) => b.name === "2026-10-24-in-wt").state, "draft");
  assert.equal(p.blueprints.find((b) => b.name === NAME).file, BP);
});

test("parsePrompt finds a detached blueprint by its path from the checkout or from the home", () => {
  const { dir, home } = detached();
  write(join(home, ".planning", "blueprints", `${NAME}.md`), blueprint("- [x] Stage 1 — api\n- [ ] Review\n- [ ] Spec merged"));
  assert.equal(parsePrompt(`/selo-flow:build ${BP}`, dir).step, "review");
  assert.equal(parsePrompt(`/selo-flow:build .planning/blueprints/${NAME}.md`, dir).step, "review");
  assert.equal(parsePrompt(`/selo-flow:build .planning/blueprints/${NAME}.md`, dir).blueprint, NAME);
});

test("hooks in a detached project: edits under .selo/ name the run's blueprint and sheets, both repositories' commits count", () => {
  const { dir, home, g, h } = detached();
  const ops = mkdtempSync(join(tmpdir(), "selo-feed-ops-"));
  const base = { session_id: "d1", cwd: dir };
  const session = () => JSON.parse(readFileSync(join(ops, "sessions", "d1.json"), "utf8"));
  const projectFile = () => JSON.parse(readFileSync(join(ops, "projects", `${rootKey(dir)}.json`), "utf8"));

  hook(ops, { ...base, hook_event_name: "SessionStart" });
  assert.equal(session().selo, true);
  hook(ops, { ...base, hook_event_name: "UserPromptSubmit", prompt: "/selo-flow:fastlane due dates" });
  write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n- **FR-02** — Shows dates.\n");
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(home, ".planning", "pages", "home.md") } });
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(home, ".planning", "blueprints", `${NAME}.md`) } });
  write(join(dir, "api", "index.js"), "export default 2;\n");
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(dir, "api", "index.js") } });
  assert.deepEqual(session().current.sheets, ["home"]);
  assert.equal(session().current.blueprint, NAME);
  assert.deepEqual(session().touchedFiles, [".selo/.planning/pages/home.md", `.selo/.planning/blueprints/${NAME}.md`, "api/index.js"]);
  hook(ops, { ...base, hook_event_name: "Stop", last_assistant_message: "Done." });
  assert.deepEqual(session().dirtyFiles, [".selo/.planning/pages/home.md", "api/index.js"], "the companion's dirty files count");

  // The project's commit, then the companion's (`git -C .selo`), in one command: both found, the companion's marked.
  const out1 = g("commit", "-am", "Show due dates");
  const out2 = h("commit", "-am", "fix(home): due dates", "-m", "Spec: home +FR-02\n\nCode: x");
  const cmd = 'git commit -am "Show due dates" && git -C .selo commit -am "fix(home): due dates" -m "Spec: home +FR-02"';
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: cmd }, tool_response: { stdout: out1 + out2 } });
  let commits = session().current.commits;
  assert.deepEqual(commits.map((c) => [c.subject, c.companion ?? false]), [["Show due dates", false], ["fix(home): due dates", true]]);
  assert.equal(commits[1].spec, "home +FR-02");
  assert.equal(commits[1].sha, h("log", "-1", "--format=%h").trim());

  // A companion commit run from inside .selo/ (a lone `cd .selo`), its output cut: found by its subject in the companion.
  write(join(home, ".planning", "ideas.md"), "# Ideas\n");
  h("add", ".");
  h("commit", "-q", "-m", "docs(app): ideas");
  hook(ops, { ...base, cwd: home, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: 'git commit -q -m "docs(app): ideas" -- .planning/ideas.md' } });
  commits = session().current.commits;
  assert.deepEqual(commits.at(-1).subject, "docs(app): ideas");
  assert.equal(commits.at(-1).companion, true);
  assert.equal(session().root, projectFile().root);
  assert.equal(projectFile().detached, true);
});

test("a build's stage committed in the companion moves its step", () => {
  const { dir, home, h } = detached();
  write(join(home, ".planning", "blueprints", `${NAME}.md`), blueprint("- [ ] Stage 1 — api\n- [ ] Stage 2 — web\n- [ ] Review\n- [ ] Spec merged").replace("1. api — `feat(due-date): api — optional due date`", "1. api — `feat(due-date): api — optional due date`\n2. web — `feat(due-date): web — dates`"));
  h("commit", "-qam", "docs(due-date): two stages");
  const ops = mkdtempSync(join(tmpdir(), "selo-feed-ops-"));
  const base = { session_id: "d2", cwd: dir };
  const session = () => JSON.parse(readFileSync(join(ops, "sessions", "d2.json"), "utf8"));
  hook(ops, { ...base, hook_event_name: "UserPromptSubmit", prompt: `/selo-flow:build ${BP}` });
  assert.equal(session().current.step, "stage:1");
  write(join(home, ".planning", "blueprints", `${NAME}.md`), readFileSync(join(home, ".planning", "blueprints", `${NAME}.md`), "utf8").replace("- [ ] Stage 1", "- [x] Stage 1"));
  const out = h("commit", "-am", "feat(due-date): api — optional due date", "-m", `Spec: pending (.planning/blueprints/${NAME}.md)`);
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `git -C .selo commit -am "feat(due-date): api — optional due date" -m "Spec: pending (.planning/blueprints/${NAME}.md)"` }, tool_response: { stdout: out } });
  assert.equal(session().current.step, "stage:2");
  hook(ops, { ...base, hook_event_name: "Stop", last_assistant_message: "Stage 1 done." });
  assert.equal(session().current.resumePrompt, `/selo-flow:build ${BP}`);
});

// A project's folder of a shared companion (`project` BR-28): the clone `.selo/` checks out the project's branch
// `{folder}/main`, which holds its folder only; paths from the checkout are `.selo/{folder}/…`, git runs in the clone.
const FOLDER = "cookies";
const SBP = `.selo/${FOLDER}/.planning/blueprints/${NAME}.md`;
const shared = () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-feed-shared-")));
  const top = join(dir, ".selo");
  const home = join(top, FOLDER);
  const g = gitIn(dir);
  g("init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  g("add", ".");
  g("commit", "-q", "-m", "init");
  mkdirSync(top);
  const h = gitIn(top);
  h("init", "-q", "-b", "main");
  write(join(top, "README.md"), "# Companions\n");
  h("add", ".");
  h("commit", "-q", "-m", "init");
  h("checkout", "-q", "--orphan", `${FOLDER}/main`);
  h("rm", "-rq", "--cached", ".");
  rmSync(join(top, "README.md"));
  write(join(home, "selo.yaml"), "name: c\ncomponents:\n  - {name: api, path: api}\n");
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: b\n```\n");
  write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n");
  write(join(home, ".planning", "blueprints", `${NAME}.md`), blueprint());
  h("add", ".");
  h("commit", "-q", "-m", "docs(due-date): blueprint");
  return { dir, top, home, g, h };
};

test("sheetOf reads a page under a shared companion's folder as a page", () => {
  const s = sheetOf(`.selo/${FOLDER}/.planning/pages/home.md`, "# Home\n\nRoute: `/`\n");
  assert.equal(s.kind, "page");
  assert.equal(s.slug, "home");
  assert.equal(s.component, null);
});

test("scanProject exports a project's folder of a shared companion: paths under .selo/{folder}/, git in the clone", () => {
  const { dir, home, h } = shared();
  assert.deepEqual(rootOf(home), { root: dir, selo: true });
  write(join(home, ".planning", "blueprints", "2026-10-22-draft.md"), blueprint().replace("# Due dates", "# Draft"));
  const p = scanProject(dir);
  assert.equal(p.error, null);
  assert.equal(p.detached, true);
  assert.equal(p.manifest.name, "c");
  const bp = p.blueprints.find((b) => b.name === NAME);
  assert.equal(bp.file, SBP);
  assert.equal(bp.state, "ready");
  assert.equal(p.blueprints.find((b) => b.name === "2026-10-22-draft").state, "draft");
  const page = p.sheets.find((s) => s.slug === "home");
  assert.equal(page.file, `.selo/${FOLDER}/.planning/pages/home.md`);
  assert.equal(page.kind, "page");
  assert.equal(page.lastCommit.subject, "docs(due-date): blueprint");
  assert.equal(p.changedCount, 1);
  h("add", ".");
  h("commit", "-q", "-m", "feat(due-date): api — optional due date", "-m", `Spec: pending (.planning/blueprints/${NAME}.md)`);
  const after = scanProject(dir);
  assert.equal(after.blueprints.find((b) => b.name === NAME).stages[0].sha, h("log", "-1", "--format=%h").trim());
  assert.equal(after.changedCount, 0);
});

test("a clone with two projects' folders checked out exports the manifest's error", () => {
  const { dir, top } = shared();
  write(join(top, "other", "selo.yaml"), "name: o\ncomponents:\n  - {name: api, path: api}\n");
  const p = scanProject(dir);
  assert.match(p.error, /cookies, other/);
});

test("hooks in a shared companion: edits under its folder name the run's sheets, a `git -C .selo` commit counts as the companion's", () => {
  const { dir, home, h } = shared();
  const ops = mkdtempSync(join(tmpdir(), "selo-feed-ops-"));
  const base = { session_id: "s1", cwd: dir };
  const session = () => JSON.parse(readFileSync(join(ops, "sessions", "s1.json"), "utf8"));
  hook(ops, { ...base, hook_event_name: "UserPromptSubmit", prompt: `/selo-flow:build ${SBP}` });
  assert.equal(session().current.blueprint, NAME);
  write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n- **FR-02** — Shows dates.\n");
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(home, ".planning", "pages", "home.md") } });
  assert.deepEqual(session().current.sheets, ["home"]);
  assert.deepEqual(session().touchedFiles, [`.selo/${FOLDER}/.planning/pages/home.md`]);
  const out = h("commit", "-am", "fix(home): due dates", "-m", "Spec: home +FR-02");
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: `git -C .selo commit -am "fix(home): due dates" -m "Spec: home +FR-02" -- ${FOLDER}/.planning/pages/home.md` }, tool_response: { stdout: out } });
  const c = session().current.commits.at(-1);
  assert.equal(c.subject, "fix(home): due dates");
  assert.equal(c.companion, true);
  assert.equal(c.sha, h("log", "-1", "--format=%h").trim());
});

// A project's home in the person's vault (`project` BR-37): `{vault}/Artefacts/{folder}`, recorded in the project's git
// folder (`selo/home.json`); the vault, beside the project, holds a LifeOS note and another project's folder. From the
// base checkout the home's paths are absolute (forward slashes) and git about them runs in the vault; a worktree's
// `.selo/` is a worktree of the vault on `{folder}/{branch}`.
const VFOLDER = "kookiz";
const vaulted = () => {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-feed-vault-")));
  const dir = join(parent, "project");
  const vault = join(parent, "vault");
  const home = join(vault, "Artefacts", VFOLDER);
  mkdirSync(dir);
  mkdirSync(vault);
  const g = gitIn(dir);
  g("init", "-q", "-b", "main");
  write(join(dir, ".git", "info", "exclude"), ".selo/\n.claude/worktrees/\n.claude/local/\n");
  write(join(dir, "api", "index.js"), "export default 1;\n");
  g("add", ".");
  g("commit", "-q", "-m", "init");
  const v = gitIn(vault);
  v("init", "-q", "-b", "main");
  write(join(vault, "Daily", "note.md"), "# A LifeOS note\n");
  write(join(vault, "Artefacts", "other", "selo.yaml"), "name: other\ncomponents:\n  - {name: b, path: b}\n");
  write(join(home, "selo.yaml"), "name: k\ncomponents:\n  - {name: api, path: api}\n");
  write(join(home, "components", "api.md"), "# api\n\n```component\nkind: api\ncommands:\n  build: b\n```\n");
  write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n");
  write(join(home, ".planning", "blueprints", `${NAME}.md`), blueprint());
  v("add", ".");
  v("commit", "-q", "-m", "docs(due-date): blueprint");
  write(join(dir, ".git", "selo", "home.json"), JSON.stringify({ vault: vault.replace(/\\/g, "/"), folder: VFOLDER }) + "\n");
  const abs = (p) => join(home, p).replace(/\\/g, "/");
  return { parent, dir, vault, home, g, v, abs };
};

test("scanProject exports a vault-home project: paths absolute, drafts and commits read in the vault, LifeOS left out", () => {
  const { parent, dir, home, v, abs } = vaulted();
  try {
    assert.deepEqual(rootOf(dir), { root: dir, selo: true });
    write(join(home, ".planning", "blueprints", "2026-10-22-draft.md"), blueprint().replace("# Due dates", "# Draft"));
    // A LifeOS note and another project's folder changed: none of this project's.
    write(join(dirname(dirname(home)), "Daily", "note.md"), "# Changed\n");
    write(join(dirname(home), "other", "selo.yaml"), "name: other2\ncomponents:\n  - {name: b, path: b}\n");
    const p = scanProject(dir);
    assert.equal(p.error, null);
    assert.equal(p.detached, true);
    assert.equal(p.manifest.name, "k");
    assert.equal(p.branch, "main");
    const bp = p.blueprints.find((b) => b.name === NAME);
    assert.equal(bp.file, abs(`.planning/blueprints/${NAME}.md`));
    assert.equal(bp.state, "ready");
    assert.equal(bp.next.prompt, `/selo-flow:build .planning/blueprints/${NAME}.md`);
    assert.equal(p.blueprints.find((b) => b.name === "2026-10-22-draft").state, "draft");
    const page = p.sheets.find((s) => s.slug === "home");
    assert.equal(page.kind, "page");
    assert.equal(page.file, abs(".planning/pages/home.md"));
    assert.equal(page.lastCommit.subject, "docs(due-date): blueprint");
    assert.equal(p.changedCount, 1, "the draft only");
    v("add", "--", `Artefacts/${VFOLDER}`);
    v("commit", "-q", "-m", "feat(due-date): api — optional due date", "-m", `Spec: pending (.planning/blueprints/${NAME}.md)`);
    const after = scanProject(dir);
    assert.equal(after.blueprints.find((b) => b.name === NAME).stages[0].sha, v("log", "-1", "--format=%h").trim());
    assert.equal(after.changedCount, 0);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("a selo worktree of a vault-home project is exported from its .selo/ worktree of the vault", () => {
  const { parent, dir, g, v } = vaulted();
  try {
    const wt = join(dir, ".claude", "worktrees", "w");
    g("worktree", "add", "-q", wt, "-b", "w");
    v("worktree", "add", "-q", join(wt, ".selo"), "-b", `${VFOLDER}/w`, "refs/heads/main");
    const wh = join(wt, ".selo", "Artefacts", VFOLDER);
    write(join(wh, ".planning", "blueprints", "2026-10-24-in-wt.md"), blueprint().replace("# Due dates", "# In wt"));
    assert.deepEqual(rootOf(join(wh, ".planning")), { root: wt, selo: true });
    const p = scanProject(wt);
    assert.equal(p.error, null);
    assert.equal(p.branch, "w");
    assert.equal(p.blueprints.find((b) => b.name === "2026-10-24-in-wt").state, "draft");
    assert.equal(p.blueprints.find((b) => b.name === NAME).file, `.selo/Artefacts/${VFOLDER}/.planning/blueprints/${NAME}.md`);
    assert.equal(p.sheets.find((s) => s.slug === "home").kind, "page");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("hooks in a vault-home project: an edit in the home names the run's sheet, a `git -C {vault}` commit is the companion's", () => {
  const { parent, dir, vault, home, v, abs } = vaulted();
  const ops = mkdtempSync(join(tmpdir(), "selo-feed-ops-"));
  try {
    const base = { session_id: "v1", cwd: dir };
    const session = () => JSON.parse(readFileSync(join(ops, "sessions", "v1.json"), "utf8"));
    hook(ops, { ...base, hook_event_name: "UserPromptSubmit", prompt: `/selo-flow:build .planning/blueprints/${NAME}.md` });
    assert.equal(session().current.blueprint, NAME);
    write(join(home, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n- **FR-02** — Shows dates.\n");
    hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(home, ".planning", "pages", "home.md") } });
    // A LifeOS note edited from the session: not the project's.
    hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(vault, "Daily", "note.md") } });
    assert.deepEqual(session().current.sheets, ["home"]);
    assert.deepEqual(session().touchedFiles, [abs(".planning/pages/home.md")]);
    hook(ops, { ...base, hook_event_name: "Stop", last_assistant_message: "Done." });
    assert.deepEqual(session().dirtyFiles, [abs(".planning/pages/home.md")]);
    const out = v("commit", "-am", "fix(home): due dates", "-m", "Spec: home +FR-02");
    const cmd = `git -C ${vault.replace(/\\/g, "/")} commit -m "fix(home): due dates" -m "Spec: home +FR-02" -- Artefacts/${VFOLDER}/.planning/pages/home.md`;
    hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Bash", tool_input: { command: cmd }, tool_response: { stdout: out } });
    const c = session().current.commits.at(-1);
    assert.equal(c.subject, "fix(home): due dates");
    assert.equal(c.companion, true);
    assert.equal(c.sha, v("log", "-1", "--format=%h").trim());
  } finally {
    rmSync(parent, { recursive: true, force: true });
    rmSync(ops, { recursive: true, force: true });
  }
});

// A partially detached project (`planning: project`, `project` BR-41): `.planning/` at the root, tracked in the
// project's repository; the companion `.selo/` holds the manifest and the components' instructions only.
const partial = () => {
  const { dir, home, g, h } = detached();
  write(join(home, "selo.yaml"), "name: d\nplanning: project\ncomponents:\n  - {name: api, path: api}\n");
  h("rm", "-rq", ".planning");
  h("add", ".");
  h("commit", "-q", "-m", "planning: project");
  write(join(dir, ".planning", "pages", "home.md"), "# Home\n\nRoute: `/`\n\n## List\n\n- **FR-01** — Lists todos.\n");
  write(join(dir, ".planning", "domain", "todo.md"), "# Todo\n\n- **BR-01** — a todo has a title\n");
  write(join(dir, ".planning", "blueprints", `${NAME}.md`), blueprint());
  write(join(dir, ".planning", "mockups", "2026-10-20-list.html"), '<html><head><title>List</title><meta name="selo:mockup" content="validated"></head></html>');
  g("add", ".planning");
  g("commit", "-q", "-m", "docs(due-date): blueprint");
  return { dir, home, g, h };
};
const ROOT_BP = `.planning/blueprints/${NAME}.md`;

test("scanProject exports a partially detached root: its sheets, blueprints and mockups read at the root (BR-41)", () => {
  const { dir, g } = partial();
  write(join(dir, ".planning", "blueprints", "2026-10-22-draft.md"), blueprint().replace("# Due dates", "# Draft"));
  write(join(dir, ".planning", "mockups", "2026-10-23-new.html"), "<html><head><title>New</title></head></html>");
  const p = scanProject(dir);
  assert.equal(p.error, null);
  assert.equal(p.detached, true);
  assert.equal(p.manifest.name, "d");
  const bp = p.blueprints.find((b) => b.name === NAME);
  assert.equal(bp.file, ROOT_BP);
  assert.equal(bp.next.prompt, `/selo-flow:build ${ROOT_BP}`);
  assert.equal(p.blueprints.find((b) => b.name === "2026-10-22-draft").state, "draft");
  const home_ = p.sheets.find((s) => s.slug === "home");
  assert.equal(home_.file, ".planning/pages/home.md");
  assert.equal(home_.lastCommit.subject, "docs(due-date): blueprint");
  assert.deepEqual(p.mockups.map((m) => [m.file, m.committed]), [[".planning/mockups/2026-10-20-list.html", true], [".planning/mockups/2026-10-23-new.html", false]]);
  // A stage committed in the project's repository gives the stage its sha.
  g("add", ".planning");
  g("commit", "-q", "-m", "feat(due-date): api — optional due date", "-m", `Spec: pending (${ROOT_BP})`);
  const sha = g("log", "-1", "--format=%h").trim();
  assert.equal(scanProject(dir).blueprints.find((b) => b.name === NAME).stages[0].sha, sha);
});

test("a partially detached root: parsePrompt reads the root's blueprint, an edit of a root sheet names the run's sheets", () => {
  const { dir } = partial();
  write(join(dir, ".planning", "blueprints", `${NAME}.md`), blueprint("- [x] Stage 1 — api\n- [ ] Review\n- [ ] Spec merged"));
  assert.equal(parsePrompt(`/selo-flow:build ${ROOT_BP}`, dir).step, "review");
  const ops = mkdtempSync(join(tmpdir(), "selo-feed-ops-"));
  const base = { session_id: "p1", cwd: dir };
  const session = () => JSON.parse(readFileSync(join(ops, "sessions", "p1.json"), "utf8"));
  hook(ops, { ...base, hook_event_name: "SessionStart" });
  hook(ops, { ...base, hook_event_name: "UserPromptSubmit", prompt: "/selo-flow:fastlane due dates" });
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(dir, ".planning", "pages", "home.md") } });
  hook(ops, { ...base, hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: join(dir, ".planning", "blueprints", `${NAME}.md`) } });
  assert.deepEqual(session().current.sheets, ["home"]);
  assert.equal(session().current.blueprint, NAME);
  assert.deepEqual(session().touchedFiles, [".planning/pages/home.md", ROOT_BP]);
});
