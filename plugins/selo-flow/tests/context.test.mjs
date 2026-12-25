import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { contextOf, ROLES } from "../scripts/context.mjs";
import { detachedProject, detachedWorktree, git, vaultProject } from "./fixtures/detached.mjs";

const plugin = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(plugin, "scripts", "context.mjs");
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const STAGES = "1. api — `feat(due): api — a date`\n   - Open: `api/index.js`. Follow: `api/other.js`.\n2. web — `feat(due): web — its field`\n   - Open: `web/index.js`.";
const blueprint = (progress, handover = "") =>
  `# A due date\n\nPages: \`home\` · Domain: \`todo\` · Components: \`api\`, \`web\`\n\n## Spec delta\n- home + FR-02 — New.\n- todo ~ BR-01 — « A » → « B »\n\n## Stages\n${STAGES}\n\n## Progress\n${progress}\n${handover}`;
const FILE = ".planning/blueprints/2026-12-01-due.md";

// An attached project of two components, two sheets and a blueprint half built.
const withProject = (fn) => {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-context-")));
  const dir = join(parent, "main");
  try {
    put(join(dir, "selo.yaml"), "name: d\nlanguage: {chat: fr, repo: en}\ncomponents:\n  - {name: web, path: web, needs: [api]}\n  - {name: api, path: api}\n");
    put(join(dir, "api", "CLAUDE.md"), "```component\nkind: api\nlayers: [db, routes]\ncommands:\n  build: build-api\n  test: test-api\n  demo: demo-api\n```\n");
    put(join(dir, "web", "CLAUDE.md"), "```component\nkind: front\ncommands:\n  build: build-web\n  demo: demo-web\n```\n");
    put(join(dir, ".planning", "pages", "home.md"), "# Home\n\n## List head\n\n- **FR-01** — A list.\n\n## Détail\n\n- **FR-04** — A panel.\n");
    put(join(dir, ".planning", "domain", "todo.md"), "# Todo\n\n## Business rules\n\n- **BR-01** — A.\n");
    put(join(dir, FILE), blueprint("- [x] Stage 1 — api\n- [ ] Stage 2 — web\n- [ ] Review\n- [ ] Spec merged", "\n## Handover\n- Reuse `dateOf` of `api/index.js`.\n"));
    git(dir, "init", "-q", "-b", "main");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "init");
    fn({ parent, dir, open: (role, args = [], cwd = dir, env = {}) => contextOf(role, args, { cwd, env }) });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
};
const readNow = (text) => text.split("\n").at(-1).split("): ").at(-1).split(" · ");

test("context: on the base branch, the implementer of a blueprint gets its stage, its handover, the ids and the commands", () => {
  withProject(({ dir, open }) => {
    writeFileSync(join(dir, "api", "new.js"), "1\n");
    const text = open("implementer", [FILE]);
    assert.match(text, /^d · implementer · /);
    assert.match(text, /Checkout: the base branch, shared with other sessions · branch main · base main \(0 ahead, 0 behind\) · no slot yet/);
    assert.match(text, /Settings: questions all · commit ask · land ask · merge ask · worktree never · singleCommit off · commitMessage detailed\n/);
    assert.ok(text.indexOf("- api · api/") < text.indexOf("- web · web/"), "stage order, api needed by web");
    assert.match(text, /layers db → routes[^\n]*\n {2}build: build-api · test: test-api\n/);
    assert.match(text, /Next: Stage 2 — web \(1 of 4 lines ticked\)\n2\. web — `feat\(due\): web — its field`\n {3}- Open: `web\/index\.js`\.\nHandover:\n- Reuse `dateOf`/);
    assert.ok(!text.includes("1. api — `feat"), "the other stages stay out");
    const lines = readFileSync(join(dir, FILE), "utf8").split("\n");
    const [, from, to] = /Spec delta (\d+)-(\d+)/.exec(text);
    assert.equal(lines[from - 1], "## Spec delta");
    assert.equal(lines[Number(to)], "## Stages");
    assert.match(text, /- home · [^\n]* · zones list-head, detail · next FR-05 BR-01 Q-01 · in the delta \+FR-02\n/);
    assert.match(text, /- todo · [^\n]* · in the delta BR-01\n/);
    assert.match(text, /Uncommitted: 1 file\n\?\? api\/new\.js\n/);
    assert.deepEqual(readNow(text), ["reference/rules-blueprint.md", "reference/rules-commits.md"]);
  });
});

test("context: in a worktree, its branch, its distance from the base branch and the worktree's rules", () => {
  withProject(({ parent, dir, open }) => {
    const wt = join(parent, "wt");
    git(dir, "worktree", "add", "-q", wt, "-b", "due");
    put(join(wt, "x.txt"), "1\n");
    git(wt, "add", ".");
    git(wt, "commit", "-q", "-m", "x");
    const text = open("planner", ["home#detail"], join(wt, "api"));
    assert.match(text, /Checkout: a worktree · branch due · base main \(1 ahead, 0 behind\)/);
    assert.match(text, /- home · [^\n]*next FR-05/);
    assert.match(text, /Open blueprints on these sheets: 1\n- 2026-12-01-due\.md · next: Stage 2 — web\n/);
    assert.match(text, /Uncommitted: none/);
    assert.deepEqual(readNow(text), ["reference/rules-blueprint.md", "reference/rules-specs.md", "reference/rules-commits.md", "templates/planning/blueprint.md", "reference/rules-worktree.md"]);
  });
});

test("context: the main checkout on a branch under test, or on another branch, or on none", () => {
  withProject(({ dir, open }) => {
    git(dir, "checkout", "-q", "-b", "due");
    assert.match(open("implementer"), /Checkout: the main checkout, on neither the base branch nor a branch under test · branch due/);
    put(join(dir, ".git", "selo", "landings", "due.json"), JSON.stringify({ worktree: "due", branch: "due" }));
    const text = open("implementer");
    assert.match(text, /Checkout: the main checkout on a branch under test · branch due/);
    assert.ok(readNow(text).includes("reference/rules-under-test.md"));
    assert.ok(!readNow(text).includes("reference/rules-worktree.md"));
    git(dir, "checkout", "-q", "--detach");
    assert.match(open("implementer"), /branch none \(detached HEAD\)/);
  });
});

test("context: a project with fixed ports says that its app has one instance, another says nothing", () => {
  withProject(({ dir, open }) => {
    assert.doesNotMatch(open("orchestrator"), /one instance of the app/);
    writeFileSync(join(dir, "selo.yaml"), `fixed_ports: true\n${readFileSync(join(dir, "selo.yaml"), "utf8")}`);
    assert.match(open("orchestrator"), /^Checkout: [^\n]* · one instance of the app for every checkout/m);
  });
});

test("context: a detached project, its home, its companion's uncommitted files; a worktree, and a home in the vault", () => {
  const { dir, home } = detachedProject();
  try {
    writeFileSync(join(home, ".planning", "ideas.md"), "x\n");
    const text = contextOf("planner", ["todo"], { cwd: dir, env: {} });
    assert.match(text, /Detached project: selo's files in [^\n]*\/\.selo · [^\n]*, base main\n/);
    assert.match(text, /- todo · [^\n]*next FR-01 BR-02/);
    assert.match(text, /Uncommitted: 1 file\n\?\? \.selo\/\.planning\/ideas\.md/);
    assert.ok(readNow(text).includes("reference/rules-detached.md"));
    const wt = contextOf("tester", [], { cwd: detachedWorktree(dir, "due"), env: {} });
    assert.match(wt, /Checkout: a worktree · branch due/);
    assert.deepEqual(readNow(wt), ["reference/rules-run.md", "reference/rules-detached.md"]);
    git(dir, "worktree", "add", "-q", join(dir, ".claude", "worktrees", "bare"), "-b", "bare");
    const lost = spawnSync(process.execPath, [cli, "planner"], { cwd: join(dir, ".claude", "worktrees", "bare"), encoding: "utf8" });
    assert.equal(lost.status, 1);
    assert.match(lost.stderr, /landing\.mjs companion /, "a worktree without its companion is told to make it");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const vault = vaultProject();
  try {
    assert.match(contextOf("planner", ["todo"], { cwd: vault.dir, env: {} }), /- todo · [^\n]*next FR-01 BR-02/);
  } finally {
    rmSync(vault.parent, { recursive: true, force: true });
  }
});

test("context: a blueprint's end, its merge, a draft, one of 1.0 and a missing one", () => {
  withProject(({ dir, open }) => {
    writeFileSync(join(dir, FILE), blueprint("- [x] Stage 1 — api\n- [x] Stage 2 — web\n- [ ] Review\n- [ ] Spec merged"));
    const finish = open("implementer", [FILE]);
    assert.match(finish, /Next: Review \(2 of 4 lines ticked\)\nIts lines/);
    assert.deepEqual(readNow(finish).slice(2), ["skills/build/end.md", "reference/rules-changelog.md"]);
    writeFileSync(join(dir, FILE), blueprint("- [x] Stage 1 — api\n- [x] Stage 2 — web\n- [x] Review\n- [-] Browser test: not run (no front change)\n- [x] Spec merged"));
    assert.match(open("orchestrator", [FILE]), /MERGED: the work is done\nNext: nothing open in Progress \(5 of 5 lines ticked\)/);
    const draft = ".planning/blueprints/2026-12-02-draft.md";
    writeFileSync(join(dir, draft), blueprint("- [ ] Stage 1 — api"));
    assert.match(open("implementer", [draft]), /NOT COMMITTED: a draft\nNext: Stage 1 — api/);
    writeFileSync(join(dir, draft), `# Old\n\nLegacy: a 1.0 plan\n`);
    assert.match(open("implementer", [draft]), /LEGACY/);
    assert.throws(() => open("implementer", ["nope.md"]), /No blueprint nope\.md in this checkout/);
    assert.match(open("planner", ["new-page"]), /- new-page · no such sheet \(a new one\?\)\nOpen blueprints on these sheets: none/);
  });
});

test("context: the person's settings, a project's own file included, choose the files to read", () => {
  withProject(({ dir, open }) => {
    const env = { SELO_QUESTIONS: "none", SELO_SINGLE_COMMIT: "on", SELO_TARGET: "develop", SELO_EFFORT_PLANNER: "high" };
    put(join(dir, ".claude", "settings.local.json"), JSON.stringify({ env: { SELO_MODE: "auto" } }));
    const text = open("orchestrator", [], dir, { ...env, SELO_MODE: "auto", SELO_COMMITS: "ask" });
    assert.match(text, /Settings: questions none · commit auto · land auto [^\n]*singleCommit on [^\n]*unapplied SELO_TARGET=develop/);
    assert.match(text, /planner opus \(high\)/);
    assert.match(text, /pages: home\ndomain: todo\nOpen blueprints: 1\n/);
    assert.deepEqual(readNow(text), ["reference/rules-lanes.md", "reference/rules-autonomous.md", "reference/rules-orchestrator.md"]);
    assert.ok(readNow(open("implementer", [], dir, env)).includes("reference/rules-single-commit.md"));
    assert.ok(!readNow(open("orchestrator")).includes("reference/rules-orchestrator.md"));
  });
});

test("context: every list is capped, so that a large project still fits one screen", () => {
  withProject(({ dir, open }) => {
    const names = Array.from({ length: 60 }, (_, i) => `part-${i}`);
    writeFileSync(join(dir, "selo.yaml"), `name: d\ncomponents:\n${names.map((n) => `  - {name: ${n}, path: ${n}}`).join("\n")}\n`);
    for (const n of names) put(join(dir, ".planning", "pages", `${n}.md`), `# X\n\n${names.map((z) => `## ${z}\n`).join("\n")}`);
    const delta = names.flatMap((n) => names.map((_, i) => `- ${n} ~ FR-${i + 10} — « a » → « b »`)).join("\n");
    writeFileSync(join(dir, FILE), `# ${"Long ".repeat(200)}\n\n## Spec delta\n${delta}\n\n## Stages\n1. a — ${"word ".repeat(2000)}\n\n## Progress\n- [ ] Stage 1 — a\n\n## Handover\n${"- a line\n".repeat(50)}`);
    for (const role of ROLES) {
      for (const args of [[], [FILE]]) {
        const text = open(role, args);
        assert.ok(text.length < 15_000 && text.split("\n").length < 80, `${role} ${args}: ${text.length} characters`);
      }
    }
  });
});

test("context CLI: writes nothing, not even git's index; a wrong role and a folder with no project are refused", () => {
  withProject(({ parent, dir }) => {
    const index = join(dir, ".git", "index");
    writeFileSync(join(dir, "api", "CLAUDE.md"), readFileSync(join(dir, "api", "CLAUDE.md"))); // git would refresh its index
    const before = statSync(index).mtimeMs;
    const run = (cwd, ...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
    const r = run(dir, "implementer", FILE);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Uncommitted: none/);
    assert.equal(statSync(index).mtimeMs, before);
    assert.ok(!existsSync(join(dir, ".git", "selo")));
    assert.equal(run(dir, "boss").status, 2);
    assert.equal(run(dir).status, 2);
    assert.equal(run(dir, "implementer", "nope.md").status, 2);
    const none = run(parent, "planner");
    assert.equal(none.status, 1);
    assert.match(none.stderr, /No selo\.yaml found/);
  });
});

test("context: the files it names exist, and each role's skill runs it and names them", () => {
  const skills = { orchestrator: ["pilot"], planner: ["blueprint"], implementer: ["build", "fastlane"], tester: ["try"] };
  withProject(({ open }) => {
    for (const role of ROLES) {
      for (const file of role === "reviewer" ? [] : [...readNow(open(role)), ...readNow(open(role, [FILE]))]) assert.ok(existsSync(join(plugin, file)), file);
      for (const skill of skills[role] ?? []) {
        const text = readFileSync(join(plugin, "skills", skill, "SKILL.md"), "utf8");
        assert.ok(text.includes(`scripts/context.mjs ${role}`), skill);
        for (const file of readNow(open(role, skill === "build" ? [FILE] : []))) assert.ok(text.includes(file.split("/").at(-1)), `${skill}: ${file}`);
      }
    }
  });
  assert.ok(readFileSync(join(plugin, "agents", "reviewer.md"), "utf8").includes("scripts/context.mjs reviewer"));
});
