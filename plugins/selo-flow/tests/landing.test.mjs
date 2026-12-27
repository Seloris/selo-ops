import "./long-temp.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "landing.mjs");

const git = (cwd, ...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8" });

// A temp main checkout and a worktree `wt` whose branch adds b.txt in one squashed-like commit.
const setup = () => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-landing-")));
  const main = join(dir, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "a.txt"), "a\n");
  git(main, "add", "a.txt");
  git(main, "commit", "-q", "-m", "init");
  const wt = join(dir, "wt");
  assert.equal(git(main, "worktree", "add", "-q", wt, "-b", "wt").status, 0);
  writeFileSync(join(wt, "b.txt"), "b\n");
  git(wt, "add", "b.txt");
  git(wt, "commit", "-q", "-m", "feat(x): one", "-m", "Spec: none (test)");
  return { dir, main, wt };
};

const run = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
const json = (out) => {
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
};

const withRepo = (fn) => {
  const t = setup();
  try {
    fn(t);
  } finally {
    rmSync(t.dir, { recursive: true, force: true });
  }
};

test("add writes every field, path in forward slashes, status ready", () =>
  withRepo(({ main, wt }) => {
    const e = json(run(main, "add", wt, "--base", "main", "--changelog", "Added — x.", "--blueprint", ".planning/blueprints/x.md"));
    assert.equal(e.worktree, "wt");
    assert.equal(e.path, wt.replace(/\\/g, "/").replace(/^[a-z]:/, (d) => d.toUpperCase()));
    assert.doesNotMatch(e.path, /\\/);
    assert.equal(e.branch, "wt");
    assert.equal(e.baseBranch, "main");
    assert.equal(e.sha, git(wt, "rev-parse", "--short", "HEAD").stdout.trim());
    assert.equal(e.subject, "feat(x): one");
    assert.equal(e.body, "Spec: none (test)");
    assert.deepEqual(e.files, ["b.txt"]);
    assert.equal(e.changelog, "Added — x.");
    assert.equal(e.blueprint, ".planning/blueprints/x.md");
    assert.ok(!Number.isNaN(Date.parse(e.readyAt)));
    assert.equal(e.status, "ready");
    assert.equal(e.reason, null);
    const stored = json(run(main, "list"));
    assert.deepEqual(stored, [e]);
    json(run(main, "remove", "wt"));
    const plain = json(run(wt, "add", ".", "--base", "main"));
    assert.equal(plain.changelog, null);
    assert.equal(plain.blueprint, null);
  }));

test("a second add overwrites the entry with the new sha, keeping blueprint and changelog", () =>
  withRepo(({ main, wt }) => {
    const first = json(run(main, "add", wt, "--base", "main", "--changelog", "Added — x.", "--blueprint", "b.md"));
    json(run(main, "fail", "wt", "conflict"));
    git(wt, "commit", "-q", "--allow-empty", "-m", "feat(x): two");
    const second = json(run(main, "add", wt, "--base", "main"));
    assert.notEqual(second.sha, first.sha);
    assert.equal(second.subject, "feat(x): two");
    assert.equal(second.status, "ready");
    assert.equal(second.reason, null);
    assert.equal(second.changelog, "Added — x.");
    assert.equal(second.blueprint, "b.md");
    assert.equal(json(run(main, "list")).length, 1);
  }));

test("list returns every entry and skips the lock folder", () =>
  withRepo(({ main, wt }) => {
    assert.deepEqual(json(run(main, "list")), []);
    json(run(main, "add", wt, "--base", "main"));
    const landings = join(git(main, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim(), "selo", "landings");
    mkdirSync(join(landings, "slots.lock")); // a lock held by another run, left in place
    writeFileSync(join(landings, "other.json"), JSON.stringify({ worktree: "other", status: "ready" }));
    assert.deepEqual(json(run(wt, "list")).map((e) => e.worktree).sort(), ["other", "wt"]);
  }));

test("landing and fail set the status and the reason", () =>
  withRepo(({ main, wt }) => {
    json(run(main, "add", wt, "--base", "main"));
    const landing = json(run(main, "landing", "wt"));
    assert.equal(landing.status, "landing");
    assert.equal(landing.reason, null);
    const failed = json(run(main, "fail", "wt", "branch moved since the entry"));
    assert.equal(failed.status, "failed");
    assert.equal(failed.reason, "branch moved since the entry");
    assert.equal(json(run(main, "list"))[0].status, "failed");
  }));

test("show prints the entry and writes nothing; a missing entry exits 6, the entries named", () =>
  withRepo(({ main, wt }) => {
    const added = json(run(wt, "add", ".", "--base", "main"));
    const landings = join(git(main, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim(), "selo", "landings");
    const before = readFileSync(join(landings, "wt.json"), "utf8");
    assert.deepEqual(json(run(wt, "show", "wt")), added);
    assert.equal(readFileSync(join(landings, "wt.json"), "utf8"), before);
    assert.equal(statusOf(main), "ready");
    const missing = run(wt, "show", "nope");
    assert.equal(missing.status, 6);
    assert.match(missing.stderr, /no landing entry for nope; entries: wt \(ready\)/);
  }));

test("landing is refused from a worktree, the entry left ready", () =>
  withRepo(({ main, wt }) => {
    json(run(wt, "add", ".", "--base", "main"));
    const out = run(wt, "landing", "wt");
    assert.equal(out.status, 1);
    assert.match(out.stderr, /run from the checkout of main, not wt/);
    assert.equal(statusOf(main), "ready");
  }));

test("remove deletes the entry", () =>
  withRepo(({ main, wt }) => {
    json(run(main, "add", wt, "--base", "main"));
    json(run(main, "remove", "wt"));
    assert.deepEqual(json(run(main, "list")), []);
    const landings = join(git(main, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim(), "selo", "landings");
    assert.ok(!existsSync(join(landings, "wt.json")));
    assert.ok(!readdirSync(landings).includes("slots.lock"));
  }));

test("an unknown worktree on landing, fail or remove exits non-zero", () =>
  withRepo(({ main }) => {
    for (const args of [["landing", "nope"], ["fail", "nope", "why"], ["remove", "nope"]]) {
      const out = run(main, ...args);
      assert.notEqual(out.status, 0, args.join(" "));
      assert.match(out.stderr, /no landing entry for nope/);
    }
  }));

test("add reads the files when a remote is named like the base branch", () =>
  withRepo(({ main, wt }) => {
    git(main, "update-ref", "refs/remotes/main/HEAD", "HEAD"); // makes `main` ambiguous (git's DWIM matches refs/remotes/main/HEAD); diff only warns on it, worktree add refuses it
    assert.deepEqual(json(run(main, "add", wt, "--base", "main")).files, ["b.txt"]);
  }));

// land: a Claude home with an empty sessions folder (no live session), unless the test writes one.
const landRun = (cwd, home, ...args) => spawnSync(process.execPath, [script, "land", ...args], { cwd, encoding: "utf8", env: { ...process.env, SELO_CLAUDE_HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
const withLand = (fn) =>
  withRepo((t) => {
    const home = join(t.dir, "claude-home");
    mkdirSync(join(home, "sessions"), { recursive: true });
    fn({ ...t, home, land: (...args) => landRun(t.main, home, ...args) });
  });
const head = (cwd) => git(cwd, "rev-parse", "HEAD").stdout.trim();
const statusOf = (main) => json(run(main, "list"))[0]?.status;

test("land without --yes prints what would land and writes nothing", () =>
  withLand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    const before = head(main);
    const [r] = json(land("wt"));
    assert.equal(r.action, "would land");
    assert.equal(r.subject, "feat(x): one");
    assert.equal(r.body, "Spec: none (test)");
    assert.deepEqual(r.files, ["b.txt"]);
    assert.equal(r.checks, "ok");
    assert.deepEqual(r.land, [], "no land command to run");
    assert.equal(head(main), before);
    assert.equal(statusOf(main), "ready");
    assert.ok(existsSync(wt));
  }));

test("land --yes squashes the branch onto the base, removes the entry, the worktree and the branch", () =>
  withLand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(r.worktreeRemoval, "removed: worktree and branch");
    assert.equal(git(main, "log", "-1", "--format=%s%n%b").stdout.trim(), "feat(x): one\nSpec: none (test)");
    assert.equal(r.commit, git(main, "rev-parse", "--short", "HEAD").stdout.trim());
    assert.ok(existsSync(join(main, "b.txt")));
    assert.deepEqual(json(run(main, "list")), []);
    assert.ok(!existsSync(wt));
    assert.equal(git(main, "branch", "--list", "wt").stdout.trim(), "");
    assert.equal(git(main, "status", "--porcelain").stdout, "");
    assert.ok(!existsSync(join(main, ".git", "SQUASH_MSG")));
  }));

test("land --yes keeps a worktree whose Claude session is live, exit 0", () =>
  withLand(({ main, wt, home, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(home, "sessions", "1.json"), JSON.stringify({ cwd: wt, pid: process.pid }));
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.match(r.worktreeRemoval, /^kept: live session/);
    assert.ok(existsSync(wt));
    assert.match(git(main, "branch", "--list", "wt").stdout, /\bwt\b/);
  }));

test("land: a missing entry exits 6, a moved branch 4 (failed with --yes only), dirty files 5", () =>
  withLand(({ main, wt, land }) => {
    assert.equal(land("nope").status, 6);
    json(run(main, "add", wt, "--base", "main"));
    git(wt, "commit", "-q", "--allow-empty", "-m", "later");
    const moved = land("wt");
    assert.equal(moved.status, 4);
    assert.match(JSON.parse(moved.stdout)[0].reason, /branch moved since the entry/);
    assert.equal(statusOf(main), "ready", "a dry run writes nothing");
    assert.equal(land("wt", "--yes").status, 4);
    assert.equal(statusOf(main), "failed");
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(main, "b.txt"), "someone else's\n");
    const dirty = land("wt", "--yes");
    assert.equal(dirty.status, 5);
    assert.match(JSON.parse(dirty.stdout)[0].reason, /dirty files in the base checkout: b\.txt/);
  }));

test("land: a merge conflict exits 3 with its files", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(wt, "a.txt"), "wt\n");
    git(wt, "commit", "-q", "-am", "feat(x): two");
    writeFileSync(join(main, "a.txt"), "main\n");
    git(main, "commit", "-q", "-am", "other");
    json(run(main, "add", wt, "--base", "main"));
    const out = land("wt");
    assert.equal(out.status, 3);
    assert.deepEqual(JSON.parse(out.stdout)[0].conflicts, ["a.txt"]);
  }));

test("land: a clean merge that gives two specs the same id is a conflict, exit 3, the ids named", () =>
  withLand(({ main, wt, land }) => {
    const sheet = join(".planning", "pages", "home.md");
    const lines = ["# Home", "- **FR-01** — A.", "", "1", "2", "3", "4", "5", "", "- **BR-01** — B.", ""];
    mkdirSync(join(main, ".planning", "pages"), { recursive: true });
    writeFileSync(join(main, sheet), lines.join("\n"));
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "spec");
    git(wt, "merge", "-q", "main");
    writeFileSync(join(wt, sheet), [...lines.slice(0, 10), "- **FR-02** — From wt.", ""].join("\n"));
    git(wt, "commit", "-q", "-am", "feat(x): wt");
    writeFileSync(join(main, sheet), [...lines.slice(0, 2), "- **FR-02** — From main.", ...lines.slice(2)].join("\n"));
    git(main, "commit", "-q", "-am", "feat(y): main");
    json(run(main, "add", wt, "--base", "main"));
    const out = land("wt", "--yes");
    assert.equal(out.status, 3, out.stderr);
    const [r] = JSON.parse(out.stdout);
    assert.deepEqual(r.duplicates, [{ file: ".planning/pages/home.md", ids: ["FR-02"] }]);
    assert.match(r.reason, /duplicate ids: \.planning\/pages\/home\.md FR-02/);
    assert.equal(statusOf(main), "failed");
  }));

test("land of several names lands in order and stops at the first failure", () =>
  withLand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    const out = land("wt", "nope", "wt", "--yes");
    assert.equal(out.status, 6);
    assert.deepEqual(JSON.parse(out.stdout).map((r) => r.action), ["landed", "failed"]);
  }));

test("add is refused on the checkout of the base branch, nothing registered", () =>
  withRepo(({ main }) => {
    const out = run(main, "add", ".", "--base", "main");
    assert.equal(out.status, 1);
    assert.match(out.stderr, /is the checkout of main/);
    assert.deepEqual(json(run(main, "list")), []);
  }));

test("land takes a worktree by its branch too", () =>
  withLand(({ main, wt, land }) => {
    git(wt, "branch", "-m", "feature-x");
    json(run(main, "add", wt, "--base", "main"));
    const [r] = json(land("feature-x", "--yes"));
    assert.equal(r.worktree, "wt");
    assert.equal(r.action, "landed");
    assert.deepEqual(json(run(main, "list")), []);
  }));

test("land --yes: a file deleted on both sides is left out of the commit", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(main, "c.txt"), "c\n");
    git(main, "add", "c.txt");
    git(main, "commit", "-q", "-m", "c");
    git(wt, "merge", "-q", "main");
    git(wt, "rm", "-q", "c.txt");
    git(wt, "commit", "-q", "-m", "feat(x): drop c");
    git(main, "rm", "-q", "c.txt");
    git(main, "commit", "-q", "-m", "drop c too");
    const e = json(run(main, "add", wt, "--base", "main"));
    assert.ok(e.files.includes("c.txt"));
    const out = land("wt", "--yes");
    assert.equal(out.status, 0, out.stdout + out.stderr);
    assert.ok(existsSync(join(main, "b.txt")));
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

// Another session's work in the shared checkout: f.txt staged, a.txt changed unstaged.
const otherSession = (main) => {
  writeFileSync(join(main, "f.txt"), "theirs\n");
  git(main, "add", "f.txt");
  writeFileSync(join(main, "a.txt"), "their edit\n");
};
const assertOtherSessionKept = (main) => {
  assert.equal(git(main, "diff", "--cached", "--name-only").stdout.trim(), "f.txt");
  const text = (f) => readFileSync(join(main, f), "utf8").replace(/\r\n/g, "\n"); // a system core.autocrlf may rewrite the line ends
  assert.equal(text("f.txt"), "theirs\n");
  assert.equal(text("a.txt"), "their edit\n");
};

test("land --yes: a failed commit restores the entry's files only, another session's changes kept, the entry failed", () =>
  withLand(({ main, wt, land }) => {
    const hooks = join(main, "test-hooks");
    mkdirSync(hooks);
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n");
    git(main, "config", "core.hooksPath", hooks);
    json(run(main, "add", wt, "--base", "main"));
    otherSession(main);
    const before = head(main);
    const out = land("wt", "--yes");
    assert.equal(out.status, 1);
    assert.equal(head(main), before);
    assert.ok(!existsSync(join(main, "b.txt")));
    assertOtherSessionKept(main);
    assert.equal(statusOf(main), "failed");
  }));

test("land --yes: a refused merge (the base moved, the index not clean) keeps another session's changes", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(main, "d.txt"), "d\n");
    git(main, "add", "d.txt");
    git(main, "commit", "-q", "-m", "base moved");
    json(run(main, "add", wt, "--base", "main"));
    otherSession(main);
    const before = head(main);
    const out = land("wt", "--yes");
    assert.equal(out.status, 1, out.stdout);
    assert.equal(head(main), before);
    assert.ok(!existsSync(join(main, "b.txt")));
    assertOtherSessionKept(main);
    assert.equal(statusOf(main), "failed");
  }));

// ---- changelog fragments, chained dry run, prune, resync (selo review 2026-12-10, W1, W2, W13) ----

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const runEnv = (cwd, ...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env });
const specCheck = join(dirname(script), "spec-check.mjs");
const day = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const text = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const landingsOf = (main) => join(git(main, "rev-parse", "--path-format=absolute", "--git-common-dir").stdout.trim(), "selo", "landings");
const CHANGELOG = "# Changelog\n\nIntro.\n\n## 2020-01-01\n\n- Added — Old entry.\n";

// A selo project in the main checkout (its changelog mode), synced into wt, which then commits its fragment.
const withProject = (mode, fragment, fn) =>
  withLand((t) => {
    writeFileSync(join(t.main, "selo.yaml"), `name: x\n${mode ? `changelog: ${mode}\n` : ""}components:\n  - {name: app, path: app}\n`);
    mkdirSync(join(t.main, ".planning"), { recursive: true });
    writeFileSync(join(t.main, ".planning", "changelog.md"), CHANGELOG);
    git(t.main, "add", ".");
    git(t.main, "commit", "-q", "-m", "project");
    git(t.wt, "merge", "-q", "main");
    mkdirSync(join(t.wt, ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(t.wt, ".planning", "changelog.d", "wt.md"), fragment);
    git(t.wt, "add", ".");
    git(t.wt, "commit", "-q", "-m", "feat(x): fragment");
    fn(t);
  });

test("fragments: add reads the fragment's entries; land --yes folds them into changelog.md inside the squash commit, the fragment deleted", () =>
  withProject("fragments", "- Added — The new thing.\n\n- Fixed — A bug. ([blueprint](blueprints/x.md))\n", ({ main, wt, land }) => {
    const e = json(run(main, "add", wt, "--base", "main", "--changelog", "Added — ignored."));
    assert.equal(e.changelog, "Added — The new thing.\nFixed — A bug. ([blueprint](blueprints/x.md))");
    const before = head(main);
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(git(main, "rev-parse", "HEAD~1").stdout.trim(), before, "one commit, no extra one");
    assert.equal(text(join(main, ".planning", "changelog.md")), `# Changelog\n\nIntro.\n\n## ${day()}\n\n- Added — The new thing.\n- Fixed — A bug. ([blueprint](blueprints/x.md))\n\n## 2020-01-01\n\n- Added — Old entry.\n`);
    assert.ok(!existsSync(join(main, ".planning", "changelog.d", "wt.md")));
    assert.equal(git(main, "ls-tree", "-r", "--name-only", "HEAD", ".planning/changelog.d").stdout, "");
    assert.match(git(main, "show", "--name-only", "--format=", "HEAD").stdout, /\.planning\/changelog\.md/);
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

test("fragments: a malformed fragment is refused by add and by land (dry run and --yes), exit 1, nothing written, the entry failed", () =>
  withProject("fragments", "## Heading\n- Added — fine.\n", ({ main, wt, land }) => {
    const refused = run(main, "add", wt, "--base", "main");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /malformed changelog fragment \.planning\/changelog\.d\/wt\.md: not an entry: ## Heading/);
    // the entry an earlier run left, before the fragment went bad
    mkdirSync(landingsOf(main), { recursive: true });
    writeFileSync(join(landingsOf(main), "wt.json"), JSON.stringify({ worktree: "wt", path: wt, branch: "wt", baseBranch: "main", sha: git(wt, "rev-parse", "--short", "HEAD").stdout.trim(), subject: "feat(x): one", body: "", files: [".planning/changelog.d/wt.md", "b.txt"], status: "ready", reason: null }));
    const before = head(main);
    const dry = land("wt");
    assert.equal(dry.status, 1);
    assert.match(JSON.parse(dry.stdout)[0].reason, /not an entry: ## Heading/);
    assert.equal(land("wt", "--yes").status, 1);
    assert.equal(head(main), before);
    assert.equal(statusOf(main), "failed");
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

test("fragments: no changelog.md on the base yet: created from the template by the fold", () =>
  withProject("fragments", "- Added — First.\n", ({ main, wt, land }) => {
    git(main, "rm", "-q", ".planning/changelog.md");
    git(main, "commit", "-q", "-m", "no changelog");
    git(wt, "merge", "-q", "main");
    json(run(main, "add", wt, "--base", "main"));
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    const out = text(join(main, ".planning", "changelog.md"));
    assert.match(out, /^# Changelog\n/);
    assert.ok(out.endsWith(`\n## ${day()}\n\n- Added — First.\n`), out);
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

test("fragments: a dirty changelog.md in the base checkout stops the landing, exit 5", () =>
  withProject("fragments", "- Added — x.\n", ({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(main, ".planning", "changelog.md"), CHANGELOG + "- Added — another session's.\n");
    const out = land("wt", "--yes");
    assert.equal(out.status, 5);
    assert.match(JSON.parse(out.stdout)[0].reason, /\.planning\/changelog\.md/);
  }));

test("fragments-keep: the fragment lands as it is, changelog.md untouched", () =>
  withProject("fragments-keep", "- Ajouté — Une chose.\n", ({ main, wt, land }) => {
    assert.equal(json(run(main, "add", wt, "--base", "main")).changelog, "Ajouté — Une chose.");
    json(land("wt", "--yes"));
    assert.equal(text(join(main, ".planning", "changelog.d", "wt.md")), "- Ajouté — Une chose.\n");
    assert.equal(text(join(main, ".planning", "changelog.md")), CHANGELOG);
  }));

test("file (no changelog key): a changelog.d file is an ordinary file, the flag's entry kept, no fold", () =>
  withProject(null, "- Added — x.\n", ({ main, wt, land }) => {
    assert.equal(json(run(main, "add", wt, "--base", "main", "--changelog", "Added — flag.")).changelog, "Added — flag.");
    json(land("wt", "--yes"));
    assert.ok(existsSync(join(main, ".planning", "changelog.d", "wt.md")));
    assert.equal(text(join(main, ".planning", "changelog.md")), CHANGELOG);
  }));

test("foldEntries: under today's heading when it is the newest, newest first; else a new heading above; no heading: at the end", async () => {
  const { foldEntries, fragmentEntries } = await import("../scripts/landing.mjs");
  assert.equal(foldEntries("# C\n\n## 2026-12-10\n\n- Added — old.\n", ["Fixed — new."], "2026-12-10"), "# C\n\n## 2026-12-10\n\n- Fixed — new.\n- Added — old.\n");
  assert.equal(foldEntries("# C\n\n## 2026-12-09\n\n- Added — old.\n", ["Fixed — new."], "2026-12-10"), "# C\n\n## 2026-12-10\n\n- Fixed — new.\n\n## 2026-12-09\n\n- Added — old.\n");
  assert.equal(foldEntries("# C\r\n\r\nIntro.\r\n", ["Added — a."], "2026-12-10"), "# C\r\n\r\nIntro.\r\n\r\n## 2026-12-10\r\n\r\n- Added — a.\r\n");
  assert.deepEqual(fragmentEntries("\n- Modifié — x.\r\n\n- Changed — y.\n"), ["Modifié — x.", "Changed — y."]);
  assert.throws(() => fragmentEntries("\n\n"), /no entry/);
  assert.throws(() => fragmentEntries("- Added: x\n"), /not an entry/);
});

test("land without --yes chains the names: the second is checked against the first's result, nothing written", () =>
  withLand(({ dir, main, wt, land }) => {
    writeFileSync(join(wt, "a.txt"), "from wt\n");
    git(wt, "commit", "-q", "-am", "feat(x): a");
    const wt2 = join(dir, "wt2");
    git(main, "worktree", "add", "-q", wt2, "-b", "wt2");
    writeFileSync(join(wt2, "a.txt"), "from wt2\n");
    git(wt2, "commit", "-q", "-am", "feat(y): a");
    json(run(main, "add", wt, "--base", "main"));
    json(run(main, "add", wt2, "--base", "main"));
    const refs = git(main, "for-each-ref").stdout;
    const before = head(main);
    assert.equal(json(land("wt2"))[0].action, "would land", "against the base alone it is clean");
    const out = land("wt", "wt2");
    assert.equal(out.status, 3, out.stdout);
    const [a, b] = JSON.parse(out.stdout);
    assert.equal(a.action, "would land");
    assert.deepEqual(b.conflicts, ["a.txt"]);
    assert.equal(head(main), before);
    assert.equal(git(main, "for-each-ref").stdout, refs, "no ref written");
    assert.equal(git(main, "status", "--porcelain").stdout, "");
    assert.equal(statusOf(main), "ready");
  }));

test("land without --yes: the chained tree's spec sheets are checked for duplicate ids too", () =>
  withLand(({ dir, main, wt, land }) => {
    const sheet = join(".planning", "pages", "home.md");
    const lines = ["# Home", "- **FR-01** — A.", "", "1", "2", "3", "4", "5", "", "- **BR-01** — B.", ""];
    mkdirSync(join(main, ".planning", "pages"), { recursive: true });
    writeFileSync(join(main, sheet), lines.join("\n"));
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "spec");
    git(wt, "merge", "-q", "main");
    const wt2 = join(dir, "wt2");
    git(main, "worktree", "add", "-q", wt2, "-b", "wt2");
    writeFileSync(join(wt, sheet), [...lines.slice(0, 10), "- **FR-02** — From wt.", ""].join("\n"));
    git(wt, "commit", "-q", "-am", "feat(x): wt");
    writeFileSync(join(wt2, sheet), [...lines.slice(0, 2), "- **FR-02** — From wt2.", ...lines.slice(2)].join("\n"));
    git(wt2, "commit", "-q", "-am", "feat(y): wt2");
    json(run(main, "add", wt, "--base", "main"));
    json(run(main, "add", wt2, "--base", "main"));
    const out = land("wt", "wt2");
    assert.equal(out.status, 3);
    assert.deepEqual(JSON.parse(out.stdout)[1].duplicates, [{ file: ".planning/pages/home.md", ids: ["FR-02"] }]);
  }));

test("prune removes the entries whose branch is gone or whose work is already in the base, never for a folder gone; land prunes first", () =>
  withLand(({ dir, main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    const shown = json(run(main, "show", "wt"));
    const entry = (worktree, fields) => writeFileSync(join(landingsOf(main), `${worktree}.json`), JSON.stringify({ ...shown, worktree, ...fields }));
    entry("gone", { path: join(dir, "nowhere") }); // folder gone, branch wt not landed: kept
    entry("nobranch", { branch: "nobranch" });
    git(main, "branch", "merged", "main");
    entry("merged", { branch: "merged" });
    assert.deepEqual(json(run(main, "prune")), [
      { worktree: "merged", branch: "merged", reason: "already in base" },
      { worktree: "nobranch", branch: "nobranch", reason: "branch gone" },
    ]);
    assert.deepEqual(json(run(main, "list")).map((e) => e.worktree), ["gone", "wt"]);
    json(run(main, "remove", "gone"));
    // squash-landed by hand: the base holds the work, the branch is not its ancestor; a stale `landing` status
    git(main, "merge", "-q", "--squash", "wt");
    git(main, "commit", "-q", "-m", "squash by hand");
    entry("wt", { status: "landing" });
    const dry = land("wt");
    assert.match(dry.stderr, /would prune wt \(already in base\)/);
    assert.deepEqual(json(dry).map((r) => r.action), ["pruned"]);
    assert.equal(json(run(main, "list")).length, 1, "a dry run prunes nothing");
    const out = land("wt", "--yes");
    assert.match(out.stderr, /pruned wt \(already in base\)/);
    assert.deepEqual(json(out), [{ worktree: "wt", action: "pruned", reason: "already in base" }], "a pruned name never stops the train");
    assert.deepEqual(json(run(main, "list")), []);
  }));

test("resync: the base merged into the branch, squashed again onto it with the note, registered again", () =>
  withLand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main", "--changelog", "Added — x."));
    writeFileSync(join(main, "d.txt"), "d\n");
    git(main, "add", "d.txt");
    git(main, "commit", "-q", "-m", "base moved");
    const out = runEnv(main, "resync", "wt", "--note", "Resynced after the base moved.");
    assert.equal(out.status, 0, out.stderr);
    const e = JSON.parse(out.stdout);
    assert.equal(e.sha, git(wt, "rev-parse", "--short", "HEAD").stdout.trim());
    assert.equal(e.changelog, "Added — x.", "kept");
    assert.equal(git(wt, "rev-parse", "HEAD~1").stdout.trim(), head(main), "one commit on top of the base");
    assert.equal(git(wt, "log", "-1", "--format=%s%n%b").stdout.trim(), "feat(x): one\nSpec: none (test)\n\nResynced after the base moved.");
    assert.deepEqual(e.files, ["b.txt"]);
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
  }));

test("resync: a conflict stops with exit 3 and its files, the worktree mid-merge; once resolved and added, resync concludes", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(wt, "a.txt"), "wt\n");
    git(wt, "commit", "-q", "-am", "feat(x): two");
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(main, "a.txt"), "main\n");
    git(main, "commit", "-q", "-am", "other");
    const out = runEnv(main, "resync", "wt");
    assert.equal(out.status, 3, out.stderr);
    assert.deepEqual(JSON.parse(out.stdout).conflicts, ["a.txt"]);
    assert.equal(git(wt, "rev-parse", "-q", "--verify", "MERGE_HEAD").status, 0);
    assert.equal(runEnv(main, "resync", "wt").status, 3, "unresolved: still 3");
    writeFileSync(join(wt, "a.txt"), "both\n");
    git(wt, "add", "a.txt");
    const again = runEnv(main, "resync", "wt");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(git(wt, "rev-parse", "HEAD~1").stdout.trim(), head(main));
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(text(join(main, "a.txt")), "both\n");
  }));

test("duplicate ids: land exit 3, resync, spec-check --renumber from the base checkout, resync, land", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(main, "selo.yaml"), "name: x\ncomponents:\n  - {name: app, path: app}\n");
    const sheet = join(".planning", "pages", "home.md");
    const lines = ["# Home", "- **FR-01** — A.", "", "1", "2", "3", "4", "5", "", "- **BR-01** — B (`todo` FR-02).", ""];
    mkdirSync(join(main, ".planning", "pages"), { recursive: true });
    writeFileSync(join(main, sheet), lines.join("\n"));
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "spec");
    git(wt, "merge", "-q", "main");
    writeFileSync(join(wt, sheet), [...lines.slice(0, 10), "- **FR-02** — From wt, after FR-01.", "- **FR-03** — Also wt.", ""].join("\n"));
    mkdirSync(join(wt, "tests"));
    writeFileSync(join(wt, "tests", "home.test.js"), "test('home FR-02 FR-03 FR-22', () => {});\n");
    git(wt, "add", ".");
    git(wt, "commit", "-q", "-m", "wip");
    git(wt, "reset", "-q", "--soft", "main");
    git(wt, "commit", "-q", "-m", "feat(home): wt", "-m", "Spec: home +FR-02 +FR-03 · todo ~FR-02");
    writeFileSync(join(main, sheet), [...lines.slice(0, 2), "- **FR-02** — From main.", ...lines.slice(2)].join("\n"));
    git(main, "commit", "-q", "-am", "feat(y): main");
    json(run(main, "add", wt, "--base", "main"));
    assert.equal(land("wt").status, 3);
    const first = runEnv(main, "resync", "wt");
    assert.equal(first.status, 0, first.stderr);
    const r = spawnSync(process.execPath, [specCheck, "--renumber", join(wt, sheet)], { cwd: main, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.renumbered, [{ from: "FR-02", to: "FR-04" }], "only the clashing id; the next free one past FR-03");
    assert.deepEqual(out.files.sort(), [".planning/pages/home.md", "tests/home.test.js"]);
    const home = text(join(wt, sheet));
    assert.match(home, /- \*\*FR-02\*\* — From main\./, "the other work's line keeps its id");
    assert.match(home, /- \*\*FR-04\*\* — From wt, after FR-01\./);
    assert.match(home, /B \(`todo` FR-02\)/, "a base line is never touched");
    assert.equal(text(join(wt, "tests", "home.test.js")), "test('home FR-04 FR-03 FR-22', () => {});\n", "word boundaries: FR-22 kept");
    const second = runEnv(main, "resync", "wt", "--note", "Renumbered home FR-02 → FR-04.");
    assert.equal(second.status, 0, second.stderr);
    assert.equal(git(wt, "log", "-1", "--format=%b").stdout.trim(), "Spec: home +FR-04 +FR-03 · todo ~FR-02\n\nRenumbered home FR-02 → FR-04.");
    assert.equal(git(wt, "status", "--porcelain").stdout, "", "the renumber's edits are in the squash");
    const [landed] = json(land("wt", "--yes"));
    assert.equal(landed.action, "landed");
    assert.match(text(join(main, sheet)), /FR-02\*\* — From main[\s\S]*FR-04\*\* — From wt/);
  }));

// ---- finish: the end of a work in its worktree, in one call (Selo Ops #314) ----

const SHEET_LINES = ["# Home", "- **FR-01** — A.", "", "1", "2", "3", "4", "5", "", "- **BR-01** — B.", ""];
const BLUEPRINT = ".planning/blueprints/x.md";
const blueprintText = (merged, before = "A.") => `# X\n\nPages: \`home\` · Domain: none · Components: \`app\`\n\n## Spec delta\n- home ~ FR-01 — « ${before} » → « A2. »\n- home + FR-02 — New.\n\n## Progress\n- [x] Stage 1 — app\n- [${merged ? "x" : " "}] Spec merged\n`;

// A selo project with two components and one sheet; the worktree `wt` has two commits of work on `app`, not squashed.
const withFinish = (fn) =>
  withRepo((t) => {
    const put = (dir, path, content) => {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), content);
    };
    const commit = (dir, message) => {
      git(dir, "add", ".");
      assert.equal(git(dir, "commit", "-q", "-m", message).status, 0, message);
    };
    put(t.main, "selo.yaml", "name: x\ncomponents:\n  - {name: app, path: app}\n  - {name: web, path: web}\n");
    for (const c of ["app", "web"]) put(t.main, `${c}/CLAUDE.md`, `\`\`\`component\nkind: lib\ncommands:\n  test: test ${c}\n\`\`\`\n`);
    put(t.main, ".planning/pages/home.md", SHEET_LINES.join("\n"));
    put(t.main, "app/a.js", "1\n2\n3\n");
    put(t.main, "web/w.js", "1\n");
    commit(t.main, "project");
    git(t.wt, "merge", "-q", "main");
    put(t.wt, "app/b.js", "b\n");
    commit(t.wt, "feat(x): app");
    put(t.wt, "app/b.js", "b2\n");
    commit(t.wt, "fix(x): review");
    const message = (content) => {
      writeFileSync(join(t.dir, "message.txt"), content);
      return join(t.dir, "message.txt");
    };
    const count = () => Number(git(t.wt, "rev-list", "--count", "main..HEAD").stdout);
    const landed = head(t.main);
    const finish = (...args) => runEnv(t.wt, "finish", ".", ...args);
    // A stop: its exit code, its report, nothing registered.
    const stopped = (out, code) => {
      assert.equal(out.status, code, out.stderr + out.stdout);
      assert.deepEqual(json(run(t.main, "list")), []);
      return JSON.parse(out.stdout);
    };
    fn({ ...t, put, commit, message, count, landed, finish, stopped });
  });
const MESSAGE = "feat(x): one work\n\napp — b\n\nSpec: none (test)\n";

test("finish: the branch squashed into one commit under the message, registered, never landed; a second call registers again", () =>
  withFinish(({ main, wt, message, count, landed, finish }) => {
    const out = finish("--message", message(MESSAGE), "--changelog", "Added — x.");
    const e = json(out);
    assert.equal(e.action, "registered");
    assert.equal(count(), 1);
    assert.equal(e.subject, "feat(x): one work");
    assert.equal(e.body, "app — b\n\nSpec: none (test)");
    assert.equal(e.sha, git(wt, "rev-parse", "--short", "HEAD").stdout.trim());
    assert.deepEqual(e.files, ["app/b.js", "b.txt"]);
    assert.equal(e.changelog, "Added — x.");
    assert.equal(git(wt, "show", "HEAD:app/b.js").stdout, "b2\n");
    // git's own form, which selo-feed reads the commit from.
    assert.match(out.stderr, new RegExp(`\\[wt ${e.sha}\\] feat\\(x\\): one work`));
    assert.equal(head(main), landed, "nothing lands");
    const { action, ...entry } = e;
    assert.deepEqual(json(run(main, "list")), [entry]);
    const again = json(finish("--message", message(MESSAGE)));
    assert.equal(count(), 1);
    assert.equal(again.changelog, "Added — x.");
    assert.equal(statusOf(main), "ready");
  }));

test("finish: a base that moved is merged; the work's components it changed owe their suite before the registration, exit 7", () =>
  withFinish(({ main, wt, put, commit, message, count, finish, stopped }) => {
    put(main, "web/w.js", "2\n");
    commit(main, "feat(y): web");
    json(finish("--message", message(MESSAGE)));
    assert.equal(git(wt, "show", "HEAD:web/w.js").stdout, "2\n");
    assert.equal(count(), 1, "a component the work never touched owes nothing");
    json(run(main, "remove", "wt"));
    put(main, "app/a.js", "0\n2\n3\n");
    commit(main, "feat(y): app");
    const todo = stopped(finish("--message", message(MESSAGE)), 7);
    assert.deepEqual(todo, { worktree: "wt", action: "todo", suites: [{ component: "app", path: "app", test: "test app" }] });
    assert.equal(git(wt, "show", "HEAD:app/a.js").stdout, "0\n2\n3\n", "merged, not squashed");
    json(finish("--message", message(MESSAGE)));
    assert.equal(count(), 1);
  }));

test("finish: a conflict with the base stops it, exit 3, the worktree mid-merge; resolved and added, it goes on", () =>
  withFinish(({ main, wt, put, commit, message, count, finish, stopped }) => {
    put(wt, "app/a.js", "wt\n2\n3\n");
    commit(wt, "feat(x): a");
    put(main, "app/a.js", "main\n2\n3\n");
    commit(main, "feat(y): a");
    assert.deepEqual(stopped(finish("--message", message(MESSAGE)), 3).conflicts, ["app/a.js"]);
    assert.deepEqual(stopped(finish("--message", message(MESSAGE)), 3).conflicts, ["app/a.js"], "still unresolved");
    put(wt, "app/a.js", "both\n2\n3\n");
    git(wt, "add", "app/a.js");
    assert.equal(stopped(finish("--message", message(MESSAGE)), 7).suites[0].component, "app");
    json(finish("--message", message(MESSAGE)));
    assert.equal(count(), 1);
    assert.equal(git(wt, "show", "HEAD:app/a.js").stdout, "both\n2\n3\n");
  }));

test("finish: a file not committed stops it, a new one too, exit 5, nothing changed", () =>
  withFinish(({ wt, put, message, count, finish, stopped }) => {
    put(wt, "app/new.js", "n\n");
    assert.deepEqual(stopped(finish("--message", message(MESSAGE)), 5).files, [{ file: "app/new.js", change: "new" }]);
    rmSync(join(wt, "app", "new.js"));
    put(wt, "app/a.js", "x\n");
    assert.deepEqual(stopped(finish("--message", message(MESSAGE)), 5).files, [{ file: "app/a.js", change: "modified" }]);
    assert.equal(count(), 4);
  }));

test("finish: a delta not merged yet is checked and given back, exit 7; a line in conflict or missing is the agent's", () =>
  withFinish(({ wt, put, commit, message, count, finish, stopped }) => {
    put(wt, BLUEPRINT, blueprintText(false));
    commit(wt, "docs(x): blueprint");
    const todo = stopped(finish("--blueprint", BLUEPRINT), 7);
    assert.equal(todo.delta.ok, true);
    assert.equal(todo.delta.specLine, "Spec: home ~FR-01 +FR-02");
    assert.deepEqual(todo.delta.files, { home: ".planning/pages/home.md" });
    assert.equal(todo.message, "missing");
    put(wt, BLUEPRINT, blueprintText(false, "Gone."));
    commit(wt, "docs(x): blueprint, wrong");
    const conflict = stopped(finish("--blueprint", BLUEPRINT, "--message", message(MESSAGE)), 7);
    assert.equal(conflict.delta.ok, false);
    assert.equal(conflict.delta.lines[0].status, "conflict");
    assert.equal(count(), 6, "nothing squashed");
  }));

test("finish: a delta merged is registered with its blueprint; its Spec: line is checked against the sheets", () =>
  withFinish(({ wt, put, commit, message, count, finish, stopped }) => {
    put(wt, BLUEPRINT, blueprintText(true));
    put(wt, ".planning/pages/home.md", SHEET_LINES.join("\n").replace("— A.", "— A2.\n- **FR-02** — New."));
    commit(wt, "docs(x): spec merged");
    const refused = (spec, reason) => {
      const out = finish("--blueprint", BLUEPRINT, "--message", message(`feat(x): one\n\n${spec}\n`));
      assert.match(stopped(out, 1).reason, reason);
      assert.equal(count(), 5);
    };
    refused(`Spec: pending (${BLUEPRINT})`, /pending/);
    refused("Spec: home ~FR-01 +FR-09", /home FR-09/);
    refused("Spec: nowhere +FR-01", /nowhere/);
    const e = json(finish("--blueprint", BLUEPRINT, "--message", message("feat(x): one\n\nSpec: home ~FR-01 +FR-02\n")));
    assert.equal(e.blueprint, BLUEPRINT);
    assert.equal(count(), 1);
  }));

test("finish: ids another landing took meanwhile are named before the squash, exit 3", () =>
  withFinish(({ main, wt, put, commit, message, count, finish, stopped }) => {
    put(wt, ".planning/pages/home.md", [...SHEET_LINES.slice(0, 10), "- **FR-02** — From wt.", ""].join("\n"));
    commit(wt, "feat(x): sheet");
    put(main, ".planning/pages/home.md", [...SHEET_LINES.slice(0, 2), "- **FR-02** — From main.", ...SHEET_LINES.slice(2)].join("\n"));
    commit(main, "feat(y): sheet");
    const out = stopped(finish("--message", message("feat(x): one\n\nSpec: home +FR-02\n")), 3);
    assert.deepEqual(out.duplicates, [{ file: ".planning/pages/home.md", ids: ["FR-02"] }]);
    assert.ok(count() > 1);
  }));

test("finish: a call the merge then stops says the suites that merge made due, since the next call merges nothing", () =>
  withFinish(({ main, wt, put, commit, message, finish, stopped }) => {
    put(wt, ".planning/pages/home.md", [...SHEET_LINES.slice(0, 10), "- **FR-02** — From wt.", ""].join("\n"));
    commit(wt, "feat(x): sheet");
    put(main, ".planning/pages/home.md", [...SHEET_LINES.slice(0, 2), "- **FR-02** — From main.", ...SHEET_LINES.slice(2)].join("\n"));
    put(main, "app/a.js", "0\n2\n3\n");
    commit(main, "feat(y): sheet and app");
    const suites = [{ component: "app", path: "app", test: "test app" }];
    const out = finish("--message", message(MESSAGE));
    const said = stopped(out, 3);
    assert.equal(said.duplicates.length, 1);
    assert.deepEqual(said.suites, suites);
    assert.match(out.stderr, /suites owed: app/);
    assert.equal(stopped(finish("--message", message(MESSAGE)), 3).suites, undefined, "owed once");
  }));

test("finish and resync: a base that moves between the merge and the squash is never reverted", () =>
  withFinish(({ main, wt, put, commit, message, finish }) => {
    // Another session's commit on main, right after the branch merged it.
    const hook = join(main, ".git", "hooks", "post-merge");
    const landMeanwhile = (file) => {
      mkdirSync(dirname(hook), { recursive: true });
      writeFileSync(hook, `#!/bin/sh\nexport GIT_INDEX_FILE="$(git rev-parse --git-common-dir)/other-index"\ngit read-tree refs/heads/main\ngit update-index --add --cacheinfo "100644,$(echo x | git hash-object -w --stdin),${file}"\ngit update-ref refs/heads/main "$(git -c user.name=T -c user.email=t@example.com commit-tree "$(git write-tree)" -p refs/heads/main -m other)"\n`, { mode: 0o755 });
    };
    const changed = () => git(wt, "diff", "--name-status", "HEAD^", "HEAD").stdout;
    put(main, "web/w.js", "2\n");
    commit(main, "feat(y): web");
    landMeanwhile("other.txt");
    json(finish("--message", message(MESSAGE)));
    assert.equal(git(main, "cat-file", "-e", "refs/heads/main:other.txt").status, 0, "the hook ran");
    assert.equal(changed(), "A\tapp/b.js\nA\tb.txt\n");
    landMeanwhile("third.txt");
    json(run(main, "resync", "wt"));
    assert.equal(git(main, "cat-file", "-e", "refs/heads/main:third.txt").status, 0, "the hook ran");
    assert.equal(changed(), "A\tapp/b.js\nA\tb.txt\n");
  }));

test("finish: a merge resolved after the base moved again takes the base as it is now", () =>
  withFinish(({ main, wt, put, commit, message, finish, stopped }) => {
    put(wt, "app/a.js", "wt\n2\n3\n");
    commit(wt, "feat(x): a");
    put(main, "app/a.js", "main\n2\n3\n");
    commit(main, "feat(y): a");
    stopped(finish("--message", message(MESSAGE)), 3);
    put(wt, "app/a.js", "both\n2\n3\n");
    git(wt, "add", "app/a.js");
    put(main, "web/w.js", "2\n");
    commit(main, "feat(z): web");
    assert.equal(stopped(finish("--message", message(MESSAGE)), 7).suites[0].component, "app");
    json(finish("--message", message(MESSAGE)));
    assert.equal(git(wt, "diff", "--name-status", "HEAD^", "HEAD").stdout, "M\tapp/a.js\nA\tapp/b.js\nA\tb.txt\n");
  }));

test("finish: a message file absent or empty, no Spec: line, a blueprint that does not exist: refused, nothing squashed", () =>
  withFinish(({ dir, message, count, finish, stopped }) => {
    assert.equal(stopped(finish(), 7).message, "missing");
    assert.match(stopped(finish("--message", join(dir, "none.txt")), 1).reason, /none\.txt/);
    assert.match(stopped(finish("--message", message("\n")), 1).reason, /subject/);
    assert.match(stopped(finish("--message", message("feat(x): one\n")), 1).reason, /Spec:/);
    assert.match(stopped(finish("--message", message(MESSAGE), "--blueprint", ".planning/blueprints/none.md"), 1).reason, /none\.md/);
    assert.equal(count(), 4);
    assert.equal(finish("--message").status, 2);
    assert.equal(finish("--yes").status, 2);
  }));

test("finish: a malformed changelog fragment is refused before the squash, a good one registered", () =>
  withFinish(({ main, wt, put, commit, message, count, finish, stopped }) => {
    put(main, "selo.yaml", "name: x\nchangelog: fragments\ncomponents:\n  - {name: app, path: app}\n");
    commit(main, "fragments");
    git(wt, "merge", "-q", "--no-edit", "main");
    put(wt, ".planning/changelog.d/wt.md", "no entry\n");
    commit(wt, "docs(x): fragment");
    const before = count();
    assert.match(stopped(finish("--message", message(MESSAGE)), 1).reason, /malformed changelog fragment/);
    assert.equal(count(), before);
    put(wt, ".planning/changelog.d/wt.md", "- Added — From the fragment.\n");
    commit(wt, "docs(x): fragment, fixed");
    assert.equal(json(finish("--message", message(MESSAGE))).changelog, "Added — From the fragment.");
  }));

test("finish: a commit the repository's hook refuses leaves the branch as it was", () =>
  withFinish(({ main, message, count, finish, stopped }) => {
    writeFileSync(join(main, ".git", "hooks", "commit-msg"), "#!/bin/sh\necho refused >&2\nexit 1\n", { mode: 0o755 });
    assert.match(stopped(finish("--message", message(MESSAGE)), 1).reason, /refused/);
    assert.equal(count(), 4);
  }));

test("finish: refused in the main checkout, on the base branch or not, and on a branch that adds nothing", () =>
  withFinish(({ main, wt, message, finish, stopped }) => {
    const file = message(MESSAGE);
    assert.match(stopped(runEnv(main, "finish", ".", "--message", file), 1).reason, /worktree/);
    git(main, "switch", "-q", "-c", "other");
    assert.match(stopped(runEnv(main, "finish", ".", "--message", file), 1).reason, /worktree/);
    git(main, "switch", "-q", "main");
    git(wt, "reset", "-q", "--hard", "main");
    assert.match(stopped(finish("--message", file), 1).reason, /adds nothing/);
  }));

test("land --yes: a worktree folder gone, its branch unlanded: lands from the branch, the branch removed", () =>
  withLand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    rmSync(wt, { recursive: true, force: true });
    assert.deepEqual(json(run(main, "prune")), []);
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(r.worktreeRemoval, "removed: branch (worktree folder already gone)");
    assert.ok(existsSync(join(main, "b.txt")));
    assert.equal(git(main, "branch", "--list", "wt").stdout.trim(), "");
  }));

test("fragments: a commit that fails after the fold puts changelog.md and the fragment back to HEAD, another session's changes kept", () =>
  withProject("fragments", "- Added — x.\n", ({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    const hooks = join(main, "test-hooks");
    mkdirSync(hooks);
    writeFileSync(join(hooks, "pre-commit"), "#!/bin/sh\nexit 1\n");
    git(main, "config", "core.hooksPath", hooks);
    otherSession(main);
    const before = head(main);
    assert.equal(land("wt", "--yes").status, 1);
    assert.equal(head(main), before);
    assert.equal(text(join(main, ".planning", "changelog.md")), CHANGELOG);
    assert.ok(!existsSync(join(main, ".planning", "changelog.d", "wt.md")));
    assertOtherSessionKept(main);
    assert.equal(git(main, "status", "--porcelain", "--", ".planning").stdout, "");
    assert.equal(statusOf(main), "failed");
  }));

test("resync: an unrelated dirty tracked file in the worktree stops it, exit 5, nothing changed", () =>
  withLand(({ main, wt }) => {
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(wt, "a.txt"), "unrelated edit\n");
    const before = head(wt);
    const out = runEnv(main, "resync", "wt");
    assert.equal(out.status, 5, out.stderr);
    assert.match(out.stderr, /dirty files in the worktree: a\.txt/);
    assert.equal(head(wt), before);
  }));

test("resync: a branch moved since its entry stops it, exit 4", () =>
  withLand(({ main, wt }) => {
    json(run(main, "add", wt, "--base", "main"));
    git(wt, "commit", "-q", "--allow-empty", "-m", "unreviewed");
    const out = runEnv(main, "resync", "wt");
    assert.equal(out.status, 4, out.stderr);
    assert.match(out.stderr, /moved since the entry/);
  }));

test("renumber: an id the branch only edits (~) is no clash, beside a real duplicate; two sheets renumbered, one resync renames both Spec: groups", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(main, "selo.yaml"), "name: x\ncomponents:\n  - {name: app, path: app}\n");
    const home = join(".planning", "pages", "home.md");
    const todo = join(".planning", "domain", "todo.md");
    const homeLines = ["# Home", "- **FR-01** — A.", "", "1", "2", "3", "4", "5", "", "- **FR-03** — Old rule.", ""];
    const todoLines = ["# Todo", "- **BR-01** — A.", "", "1", "2", "3", "4", "5", ""];
    mkdirSync(join(main, ".planning", "pages"), { recursive: true });
    mkdirSync(join(main, ".planning", "domain"), { recursive: true });
    writeFileSync(join(main, home), homeLines.join("\n"));
    writeFileSync(join(main, todo), todoLines.join("\n"));
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "spec");
    git(wt, "merge", "-q", "main");
    writeFileSync(join(wt, home), [...homeLines.slice(0, 9), "- **FR-03** — New wording.", "- **FR-04** — From wt.", ""].join("\n"));
    writeFileSync(join(wt, todo), [...todoLines, "- **BR-02** — From wt.", ""].join("\n"));
    writeFileSync(join(wt, "notes.md"), "Covers FR-04 and FR-03.\n");
    git(wt, "add", ".");
    git(wt, "commit", "-q", "-m", "wip");
    git(wt, "reset", "-q", "--soft", "main");
    git(wt, "commit", "-q", "-m", "feat(home): wt", "-m", "Spec: home ~FR-03 +FR-04 · todo +BR-02");
    writeFileSync(join(main, home), [...homeLines.slice(0, 2), "- **FR-04** — From main.", ...homeLines.slice(2)].join("\n"));
    writeFileSync(join(main, todo), [...todoLines.slice(0, 2), "- **BR-02** — From main.", ...todoLines.slice(2)].join("\n"));
    git(main, "commit", "-q", "-am", "feat(y): main");
    json(run(main, "add", wt, "--base", "main"));
    assert.equal(runEnv(main, "resync", "wt").status, 0);
    const renumber = (sheet) => JSON.parse(spawnSync(process.execPath, [specCheck, "--renumber", join(wt, sheet)], { cwd: main, encoding: "utf8" }).stdout);
    const h = renumber(home);
    assert.deepEqual(h.renumbered, [{ from: "FR-04", to: "FR-05" }], "FR-03, only edited, keeps its id");
    assert.deepEqual(h.ambiguous, [{ file: "notes.md", line: 1, text: "Covers FR-05 and FR-03." }]);
    assert.deepEqual(renumber(todo).renumbered, [{ from: "BR-02", to: "BR-03" }]);
    assert.match(text(join(wt, home)), /- \*\*FR-03\*\* — New wording\.\n- \*\*FR-05\*\* — From wt\./);
    const again = runEnv(main, "resync", "wt");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(git(wt, "log", "-1", "--format=%b").stdout.trim(), "Spec: home ~FR-03 +FR-05 · todo +BR-03");
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
  }));

// ---- a component's land command (selo review 2026-12-10, W14: the plugin version bumped at landing) ----

// Component `plg` whose land command bumps plg/version.txt and drops its fragment plg/changelog.d/wt.md, printing both.
const BUMP = `import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const v = Number(readFileSync("version.txt", "utf8")) + 1;
writeFileSync("version.txt", String(v));
const out = ["version.txt"];
if (existsSync("changelog.d/wt.md")) rmSync("changelog.d/wt.md"), out.push("changelog.d/wt.md");
console.log(out.join("\\n"));
`;
const withLandCommand = (fn) =>
  withLand((t) => {
    writeFileSync(join(t.main, "selo.yaml"), "name: x\ncomponents:\n  - {name: plg, path: plg}\n");
    mkdirSync(join(t.main, "plg"));
    writeFileSync(join(t.main, "plg", "CLAUDE.md"), "```component\nkind: lib\ncommands:\n  build: b\n  land: node bump.mjs\n```\n");
    writeFileSync(join(t.main, "plg", "bump.mjs"), BUMP);
    writeFileSync(join(t.main, "plg", "version.txt"), "1");
    git(t.main, "add", ".");
    git(t.main, "commit", "-q", "-m", "project");
    git(t.wt, "merge", "-q", "main");
    mkdirSync(join(t.wt, "plg", "changelog.d"));
    writeFileSync(join(t.wt, "plg", "changelog.d", "wt.md"), "minor: x\n");
    writeFileSync(join(t.wt, "plg", "feature.txt"), "f\n");
    git(t.wt, "add", ".");
    git(t.wt, "commit", "-q", "-m", "feat(x): plg");
    fn(t);
  });

test("land --yes: a touched component's land command runs after the squash, its files in the same commit", () =>
  withLandCommand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    assert.deepEqual(json(land("wt"))[0].land, ["plg"], "the dry run names it");
    const before = head(main);
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(git(main, "rev-parse", "HEAD~1").stdout.trim(), before, "one commit");
    assert.equal(git(main, "show", "HEAD:plg/version.txt").stdout, "2");
    assert.equal(git(main, "ls-tree", "-r", "--name-only", "HEAD", "plg/changelog.d").stdout, "", "the fragment folded away");
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

test("land: a land command that writes a file another session left dirty stops it, exit 5, their edit put back", () =>
  withLandCommand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(main, "plg", "version.txt"), "7");
    const before = head(main);
    const out = land("wt", "--yes");
    assert.equal(out.status, 5);
    assert.match(JSON.parse(out.stdout)[0].reason, /plg\/version\.txt/);
    assert.equal(head(main), before);
    assert.equal(readFileSync(join(main, "plg", "version.txt"), "utf8"), "7", "their edit kept");
    assert.equal(git(main, "status", "--porcelain").stdout, " M plg/version.txt\n", "nothing else left");
  }));

test("land --yes: another session's edit elsewhere in the land command's folder does not stop it, and stays", () =>
  withLandCommand(({ main, wt, land }) => {
    json(run(main, "add", wt, "--base", "main"));
    writeFileSync(join(main, "plg", "bump.mjs"), BUMP + "// theirs\n");
    writeFileSync(join(main, "plg", "notes.txt"), "theirs\n");
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(git(main, "show", "HEAD:plg/version.txt").stdout, "2");
    assert.equal(git(main, "status", "--porcelain").stdout, " M plg/bump.mjs\n?? plg/notes.txt\n", "their edits not committed, still there");
  }));

test("land --yes: a failed land command commits nothing and leaves the checkout clean", () =>
  withLandCommand(({ main, wt, land }) => {
    writeFileSync(join(main, "plg", "CLAUDE.md"), "```component\nkind: lib\ncommands:\n  build: b\n  land: node -e process.exit(2)\n```\n");
    git(main, "commit", "-q", "-am", "failing land");
    git(wt, "merge", "-q", "main");
    json(run(main, "add", wt, "--base", "main"));
    const before = head(main);
    assert.equal(land("wt", "--yes").status, 1);
    assert.equal(head(main), before);
    assert.equal(git(main, "status", "--porcelain").stdout, "");
  }));

test("land --yes: a work that touches no land command's folder runs none", () =>
  withLandCommand(({ main, wt, land }) => {
    git(wt, "reset", "-q", "--hard", "main");
    writeFileSync(join(wt, "c.txt"), "c\n");
    git(wt, "add", "c.txt");
    git(wt, "commit", "-q", "-m", "feat(x): c");
    json(run(main, "add", wt, "--base", "main"));
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(git(main, "show", "HEAD:plg/version.txt").stdout, "1");
  }));

test("land --yes: the land command is read from the base checkout before the squash: a work that adds it runs none at its own landing", () =>
  withLand(({ main, wt, land }) => {
    writeFileSync(join(main, "selo.yaml"), "name: x\ncomponents:\n  - {name: plg, path: plg}\n");
    mkdirSync(join(main, "plg"));
    writeFileSync(join(main, "plg", "CLAUDE.md"), "```component\nkind: lib\ncommands:\n  build: b\n```\n");
    writeFileSync(join(main, "plg", "bump.mjs"), BUMP);
    writeFileSync(join(main, "plg", "version.txt"), "1");
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "project");
    git(wt, "merge", "-q", "main");
    writeFileSync(join(wt, "plg", "CLAUDE.md"), "```component\nkind: lib\ncommands:\n  build: b\n  land: node bump.mjs\n```\n");
    git(wt, "commit", "-q", "-am", "feat(x): a land command");
    json(run(main, "add", wt, "--base", "main"));
    assert.deepEqual(json(land("wt"))[0].land, [], "main has no land command yet");
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(git(main, "show", "HEAD:plg/version.txt").stdout, "1", "not bumped: such a work bumps by hand in its worktree");
    assert.match(git(main, "show", "HEAD:plg/CLAUDE.md").stdout, /land: node bump\.mjs/);
  }));

test("land --yes: plugin-version.mjs as the land command folds the entry's fragment only, another session's stays", () =>
  withLand(({ main, wt, land }) => {
    const pv = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "plugin-version.mjs").replace(/\\/g, "/");
    writeFileSync(join(main, "selo.yaml"), "name: x\ncomponents:\n  - {name: plg, path: plg}\n");
    mkdirSync(join(main, "plg", ".claude-plugin"), { recursive: true });
    writeFileSync(join(main, "plg", "CLAUDE.md"), `\`\`\`component\nkind: lib\ncommands:\n  build: b\n  land: node "${pv}"\n\`\`\`\n`);
    writeFileSync(join(main, "plg", ".claude-plugin", "plugin.json"), '{\n  "name": "plg",\n  "version": "1.0.0"\n}\n');
    writeFileSync(join(main, "plg", "CHANGELOG.md"), "# Changelog\n");
    git(main, "add", ".");
    git(main, "commit", "-q", "-m", "project");
    git(wt, "merge", "-q", "main");
    mkdirSync(join(wt, "plg", "changelog.d"));
    writeFileSync(join(wt, "plg", "changelog.d", "wt.md"), "patch: mine\n\nVersion {version}.\n");
    git(wt, "add", ".");
    git(wt, "commit", "-q", "-m", "fix(x): plg");
    json(run(main, "add", wt, "--base", "main"));
    mkdirSync(join(main, "plg", "changelog.d"));
    writeFileSync(join(main, "plg", "changelog.d", "theirs.md"), "minor: theirs\n");
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(JSON.parse(git(main, "show", "HEAD:plg/.claude-plugin/plugin.json").stdout).version, "1.0.1");
    assert.match(git(main, "show", "HEAD:plg/CHANGELOG.md").stdout, /plg 1\.0\.1: mine\n\nVersion 1\.0\.1\./);
    assert.equal(readFileSync(join(main, "plg", "changelog.d", "theirs.md"), "utf8"), "minor: theirs\n");
    assert.equal(git(main, "status", "--porcelain", "-uall").stdout, "?? plg/changelog.d/theirs.md\n");
  }));

// A detached project (rules-detached.md): a worktree `wt` whose project branch changes api/index.js in the
// team's convention, and whose companion branch adds the fragment and a blueprint with selo's.
// `project: false`: only the companion's branch adds something; `companion: false`: only the project's.
const withDetached = async (fn, { project = true, companion = true } = {}) => {
  const { detachedProject, detachedWorktree, git: g } = await import("./fixtures/detached.mjs");
  const { dir, home: selo } = detachedProject();
  try {
    const wt = detachedWorktree(dir, "wt");
    if (project) {
      writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
      g(wt, "commit", "-q", "-am", "Add the second value");
    }
    if (companion) {
      mkdirSync(join(wt, ".selo", ".planning", "changelog.d"), { recursive: true });
      writeFileSync(join(wt, ".selo", ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
      writeFileSync(join(wt, ".selo", ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n");
      g(join(wt, ".selo"), "add", ".");
      g(join(wt, ".selo"), "commit", "-q", "-m", "feat(x): two", "-m", "Spec: todo +BR-02");
    }
    const home = join(dir, "..", `${basename(dir)}-claude-home`);
    mkdirSync(join(home, "sessions"), { recursive: true });
    try {
      await fn({ dir, selo, wt, g, land: (...args) => landRun(dir, home, ...args) });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("detached: add records the companion's squashed commit and reads the fragment from it", () =>
  withDetached(({ dir, wt, g }) => {
    const e = json(run(dir, "add", wt, "--base", "main"));
    assert.deepEqual([e.subject, e.body, e.files], ["Add the second value", "", ["api/index.js"]]);
    assert.deepEqual(e.companion, { branch: "wt", sha: g(join(wt, ".selo"), "rev-parse", "--short", "HEAD"), subject: "feat(x): two", body: "Spec: todo +BR-02", files: [".planning/changelog.d/wt.md", ".planning/domain/todo.md"] });
    assert.equal(e.changelog, "Ajouté — X.");
    g(join(wt, ".selo"), "checkout", "-q", "-b", "other");
    assert.notEqual(run(dir, "add", wt, "--base", "main").status, 0, "a companion on another branch is refused");
  }));

test("detached: land checks both sides, commits the project's squash, then the companion's with Code:, removes both worktrees", () =>
  withDetached(({ dir, selo, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    const before = [g(dir, "rev-parse", "HEAD"), g(selo, "rev-parse", "HEAD")];
    const [dry] = json(land("wt"));
    assert.equal(dry.action, "would land");
    assert.equal(dry.companion.subject, "feat(x): two");
    assert.deepEqual([g(dir, "rev-parse", "HEAD"), g(selo, "rev-parse", "HEAD")], before, "a dry run writes nothing");
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    const code = g(dir, "rev-parse", "--short", "HEAD");
    assert.equal(r.commit, code);
    assert.equal(g(dir, "log", "-1", "--format=%s%n%b"), "Add the second value", "the team's commit: nothing of selo");
    assert.deepEqual(g(dir, "show", "--name-only", "--format=", "HEAD").split(/\r?\n/), ["api/index.js"]);
    assert.equal(r.companionCommit, g(selo, "rev-parse", "--short", "HEAD"));
    assert.equal(g(selo, "log", "-1", "--format=%s%n%b"), `feat(x): two\nSpec: todo +BR-02\n\nCode: ${code}`);
    assert.match(readFileSync(join(selo, ".planning", "changelog.md"), "utf8"), /- Ajouté — X\./, "the fragment folded in the companion");
    assert.ok(!existsSync(join(selo, ".planning", "changelog.d", "wt.md")));
    assert.equal(r.worktreeRemoval, "removed: worktree and branch");
    assert.ok(!existsSync(wt));
    assert.equal(g(dir, "branch", "--list", "wt"), "");
    assert.equal(g(selo, "branch", "--list", "wt"), "");
    assert.equal(g(selo, "worktree", "list", "--porcelain").match(/^worktree /gm).length, 1);
    assert.deepEqual([g(dir, "status", "--porcelain"), g(selo, "status", "--porcelain")], ["", ""]);
  }));

test("planning: project (BR-41): add reads the project's fragment, no companion entry; land keeps the Spec: line and folds the fragment in the project", async () => {
  const { partialProject, detachedWorktree, git: g } = await import("./fixtures/detached.mjs");
  const { dir, home: selo } = partialProject();
  const home = join(dir, "..", `${basename(dir)}-claude-home`);
  mkdirSync(join(home, "sessions"), { recursive: true });
  try {
    const wt = detachedWorktree(dir, "wt");
    writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
    mkdirSync(join(wt, ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(wt, ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
    writeFileSync(join(wt, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n");
    g(wt, "add", ".");
    g(wt, "commit", "-q", "-m", "feat: two", "-m", "Spec: todo +BR-02");
    const e = json(run(dir, "add", wt, "--base", "main"));
    assert.deepEqual([e.subject, e.body, e.companion, e.changelog], ["feat: two", "Spec: todo +BR-02", null, "Ajouté — X."], "the fragment from the project's branch, the companion adding nothing");
    assert.deepEqual(e.files, [".planning/changelog.d/wt.md", ".planning/domain/todo.md", "api/index.js"]);
    const before = g(selo, "rev-parse", "HEAD");
    const [r] = json(landRun(dir, home, "wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(g(dir, "log", "-1", "--format=%s%n%b"), "feat: two\nSpec: todo +BR-02", "the project's body kept, its Spec: line the team's");
    assert.match(readFileSync(join(dir, ".planning", "changelog.md"), "utf8"), /- Ajouté — X\./, "folded in the project");
    assert.ok(!existsSync(join(dir, ".planning", "changelog.d", "wt.md")));
    assert.equal(g(selo, "rev-parse", "HEAD"), before, "no companion commit");
    assert.ok(!existsSync(wt));
    assert.equal(g(selo, "branch", "--list", "wt"), "", "the companion's branch removed too");
    assert.deepEqual([g(dir, "status", "--porcelain"), g(selo, "status", "--porcelain")], ["", ""]);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
});

// Both sides under `planning: project` (BR-41), in each kind of companion: the project's branch adds the code, the sheet
// and the fragment, the companion's a selo file of the home.
const withPartial = async (kind, fn) => {
  const fx = await import("./fixtures/detached.mjs");
  const g = fx.git;
  const made = kind === "own" ? fx.partialProject() : kind === "shared" ? fx.sharedProject({ planning: "project" }) : fx.vaultProject({ planning: "project" });
  const { dir } = made;
  const companion = made.vault ?? made.companion ?? made.home;
  const folder = { own: "", shared: "d", vault: "Artefacts/d" }[kind];
  const home = join(dir, "..", `${basename(dir)}-claude-home`);
  mkdirSync(join(home, "sessions"), { recursive: true });
  try {
    const wt = kind === "own" ? fx.detachedWorktree(dir, "wt") : kind === "shared" ? fx.sharedWorktree(dir, "wt") : fx.vaultWorktree(dir, companion, "wt");
    writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
    mkdirSync(join(wt, ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(wt, ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
    writeFileSync(join(wt, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n");
    g(wt, "add", ".");
    g(wt, "commit", "-q", "-m", "feat: two", "-m", "Spec: todo +BR-02");
    const rules = [folder, "rules/memory.md"].filter(Boolean).join("/");
    mkdirSync(join(wt, ".selo", folder, "rules"), { recursive: true });
    writeFileSync(join(wt, ".selo", rules), "# Memory\n");
    g(join(wt, ".selo"), "add", ".");
    g(join(wt, ".selo"), "commit", "-q", "-m", "docs(tooling): a memory entry", "-m", "Spec: none (tooling)");
    await fn({ dir, companion, wt, g, rules, land: (...args) => landRun(dir, home, ...args) });
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(made.parent ?? dir, { recursive: true, force: true });
  }
};

for (const kind of ["own", "shared", "vault"]) {
  test(`planning: project (BR-41), ${kind} companion: both sides land, the Spec: line and the fragment in the project, the companion's commit with Code:`, () =>
    withPartial(kind, ({ dir, companion, wt, g, rules, land }) => {
      const e = json(run(dir, "add", wt, "--base", "main"));
      assert.deepEqual([e.changelog, e.body, e.companion.files], ["Ajouté — X.", "Spec: todo +BR-02", [rules]]);
      assert.equal(json(land("wt"))[0].action, "would land");
      const [r] = json(land("wt", "--yes"));
      assert.equal(r.action, "landed", r.reason);
      const code = g(dir, "rev-parse", "--short", "HEAD");
      assert.equal(g(dir, "log", "-1", "--format=%s%n%b"), "feat: two\nSpec: todo +BR-02");
      assert.match(readFileSync(join(dir, ".planning", "changelog.md"), "utf8"), /- Ajouté — X\./, "folded in the project");
      assert.ok(!existsSync(join(dir, ".planning", "changelog.d", "wt.md")));
      assert.equal(g(companion, "log", "-1", "--format=%s%n%b"), `docs(tooling): a memory entry\nSpec: none (tooling)\n\nCode: ${code}`);
      assert.equal(g(companion, "show", "--name-only", "--format=", "HEAD"), rules, "nothing of .planning/ in the companion");
      assert.equal(r.worktreeRemoval, "removed: worktree and branch");
    }));

  test(`planning: project (BR-41), ${kind} companion: resync keeps the note and the Spec: line on the project's squash`, () =>
    withPartial(kind, ({ dir, wt, g }) => {
      json(run(dir, "add", wt, "--base", "main"));
      writeFileSync(join(dir, "api", "other.js"), "1\n");
      g(dir, "add", "api/other.js");
      g(dir, "commit", "-q", "-m", "Another change");
      const e = json(run(dir, "resync", "wt", "--note", "Kept both rules."));
      assert.equal(g(wt, "rev-parse", "HEAD^"), g(dir, "rev-parse", "HEAD"));
      assert.equal(g(wt, "log", "-1", "--format=%B"), "feat: two\n\nSpec: todo +BR-02\n\nKept both rules.");
      assert.equal(e.changelog, "Ajouté — X.", "the fragment read again");
    }));
}

test("detached: a base branch that moved: the work is built on it first; one that does not compile lands nothing on either side", () =>
  withDetached(({ dir, selo, wt, g, land }) => {
    const build = (command) => {
      const file = join(selo, "components", "api.md");
      writeFileSync(file, readFileSync(file, "utf8").replace(/^(\s+)build: .*$/m, `$1build: ${command}`));
      g(selo, "commit", "-q", "-am", "build command");
    };
    json(run(dir, "add", wt, "--base", "main"));
    build("node -e \"console.log('x.ts(1,1): error TS2304'),process.exit(2)\"");
    writeFileSync(join(dir, "other.txt"), "o\n");
    g(dir, "add", "other.txt");
    g(dir, "commit", "-q", "-m", "Another work");
    const before = [g(dir, "rev-parse", "HEAD"), g(selo, "rev-parse", "HEAD")];
    const out = land("wt", "--yes");
    assert.equal(out.status, 8, out.stderr);
    assert.match(JSON.parse(out.stdout)[0].reason, /^api does not compile on main .*TS2304/);
    assert.deepEqual([g(dir, "rev-parse", "HEAD"), g(selo, "rev-parse", "HEAD")], before);
    build("node -e 0");
    const [r] = json(land("wt", "--yes"));
    assert.deepEqual([r.action, r.build], ["landed", ["api"]]);
    assert.equal(g(dir, "log", "-1", "--format=%s"), "Add the second value");
  }));

for (const kind of ["own", "shared"])
  test(`detached, ${kind} companion: a worktree without its .selo is built where it is, never in the base checkout`, async () => {
    const fx = await import("./fixtures/detached.mjs");
    const { dir } = kind === "own" ? fx.detachedProject() : fx.sharedProject();
    const home = join(dir, "..", `${basename(dir)}-claude-home`);
    mkdirSync(join(home, "sessions"), { recursive: true });
    try {
      const selo = join(dir, ".selo");
      const file = join(selo, kind === "own" ? "" : "d", "components", "api.md");
      // It compiles what the base branch holds, not the work.
      writeFileSync(join(dir, "api", "build.cjs"), `const fs = require("fs"); fs.writeFileSync("built.txt", ""); if (fs.readFileSync("index.js", "utf8").includes("2")) { console.log("index.js(1,1): error TS1"); process.exit(2); }\n`);
      writeFileSync(join(dir, ".gitignore"), "built.txt\n");
      fx.git(dir, "add", ".");
      fx.git(dir, "commit", "-q", "-m", "Build");
      writeFileSync(file, readFileSync(file, "utf8").replace("node -e 0", "node build.cjs"));
      fx.git(selo, "commit", "-q", "-am", "build command");
      const wt = join(dir, ".claude", "worktrees", "bare");
      fx.git(dir, "worktree", "add", "-q", wt, "-b", "bare", "refs/heads/main");
      writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
      fx.git(wt, "commit", "-q", "-am", "Two");
      const entry = json(run(dir, "add", wt, "--base", "main"));
      assert.equal(entry.companion ?? null, null);
      writeFileSync(join(dir, "other.txt"), "o\n");
      fx.git(dir, "add", "other.txt");
      fx.git(dir, "commit", "-q", "-m", "Another work");
      const out = landRun(dir, home, "bare", "--yes");
      assert.equal(out.status, 8, out.stdout + out.stderr);
      assert.ok(existsSync(join(wt, "api", "built.txt")));
      assert.ok(!existsSync(join(dir, "api", "built.txt")), "the base checkout is never written");
      assert.equal(fx.git(dir, "log", "-1", "--format=%s"), "Another work");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(dir, { recursive: true, force: true });
    }
  });

test("detached: a companion conflict stops the landing before the project's commit, the entry failed", () =>
  withDetached(({ dir, selo, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    writeFileSync(join(selo, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Other.\n");
    g(selo, "commit", "-q", "-am", "docs(y): spec merged", "-m", "Spec: todo +BR-02");
    const before = g(dir, "rev-parse", "HEAD");
    const out = land("wt", "--yes");
    assert.equal(out.status, 3, out.stderr);
    assert.match(JSON.parse(out.stdout)[0].reason, /conflicts: \.planning\/domain\/todo\.md/);
    assert.equal(g(dir, "rev-parse", "HEAD"), before, "the project's squash not committed");
    assert.equal(json(run(dir, "list"))[0].status, "failed");
    assert.ok(existsSync(wt));
  }));

test("detached: resync merges both branches, a companion conflict first stops it before any squash", () =>
  withDetached(({ dir, selo, wt, g }) => {
    json(run(dir, "add", wt, "--base", "main"));
    writeFileSync(join(dir, "api", "other.js"), "1\n");
    g(dir, "add", "api/other.js");
    g(dir, "commit", "-q", "-m", "Another change");
    writeFileSync(join(selo, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Other.\n");
    g(selo, "commit", "-q", "-am", "docs(y): spec merged");
    const sha = g(wt, "rev-parse", "HEAD");
    const out = run(dir, "resync", "wt");
    assert.equal(out.status, 3, out.stderr);
    assert.equal(g(wt, "rev-parse", "HEAD^1"), sha, "the project merged, not squashed");
    writeFileSync(join(wt, ".selo", ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — Other.\n- **BR-03** — New.\n");
    g(join(wt, ".selo"), "add", ".planning/domain/todo.md");
    const e = json(run(dir, "resync", "wt", "--note", "Renumbered BR-02 to BR-03."));
    assert.equal(g(wt, "rev-parse", "HEAD^"), g(dir, "rev-parse", "HEAD"), "the project squashed onto its base");
    assert.equal(g(wt, "log", "-1", "--format=%B"), "Add the second value", "no selo note in the team's commit");
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD^"), g(selo, "rev-parse", "HEAD"));
    assert.match(g(join(wt, ".selo"), "log", "-1", "--format=%B"), /Renumbered BR-02 to BR-03\./);
    assert.equal(e.companion.sha, g(join(wt, ".selo"), "rev-parse", "--short", "HEAD"));
  }));

test("detached: companion adds the companion's worktree on the worktree's branch, from the worktree itself; said when there", async () => {
  const { detachedProject, git: g } = await import("./fixtures/detached.mjs");
  const { dir, home: selo } = detachedProject();
  try {
    const wt = join(dir, ".claude", "worktrees", "feat");
    g(dir, "worktree", "add", "-q", wt, "-b", "feat", "refs/heads/main");
    const added = json(run(wt, "companion", "."));
    assert.equal(added.action, "added");
    assert.equal(g(join(wt, ".selo"), "branch", "--show-current"), "feat");
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD"), g(selo, "rev-parse", "refs/heads/main"));
    assert.equal(json(run(dir, "companion", wt)).action, "exists");
    assert.notEqual(run(dir, "companion", dir).status, 0, "the base checkout has no companion worktree");
    const plain = mkdtempSync(join(tmpdir(), "selo-plain-"));
    try {
      g(plain, "init", "-q", "-b", "main");
      g(plain, "commit", "-q", "--allow-empty", "-m", "init");
      assert.match(run(plain, "companion", ".").stderr, /no detached project/);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("detached: finish refuses, both branches left as they were: its two commits are squashed by hand", () =>
  withDetached(({ dir, wt, g }) => {
    const before = [g(wt, "rev-parse", "HEAD"), g(join(wt, ".selo"), "rev-parse", "HEAD")];
    const out = run(wt, "finish", ".");
    assert.equal(out.status, 1);
    assert.match(JSON.parse(out.stdout).reason, /two commits/);
    assert.deepEqual([g(wt, "rev-parse", "HEAD"), g(join(wt, ".selo"), "rev-parse", "HEAD")], before);
    assert.deepEqual(json(run(dir, "list")), []);
  }));

test("detached: a companion-only work lands the companion alone, no Code: line, the project side skipped", () =>
  withDetached(
    ({ dir, selo, wt, g, land }) => {
      const e = json(run(dir, "add", wt, "--base", "main"));
      assert.deepEqual(e.files, []);
      const before = g(dir, "rev-parse", "HEAD");
      const [r] = json(land("wt", "--yes"));
      assert.equal(r.action, "landed");
      assert.equal(g(dir, "rev-parse", "HEAD"), before, "nothing committed in the project");
      assert.equal(g(selo, "log", "-1", "--format=%B"), "feat(x): two\n\nSpec: todo +BR-02");
      assert.equal(g(selo, "branch", "--list", "wt"), "");
    },
    { project: false },
  ));

test("detached: a companion commit failing after the project's keeps that commit; the next land lands the companion alone with its Code:", () =>
  withDetached(({ dir, selo, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    const hook = join(selo, ".git", "hooks", "pre-commit");
    writeFileSync(hook, "#!/bin/sh\nexit 1\n");
    const out = land("wt", "--yes");
    assert.equal(out.status, 1, out.stderr);
    const code = g(dir, "rev-parse", "--short", "HEAD");
    assert.equal(g(dir, "log", "-1", "--format=%s"), "Add the second value", "the project's commit landed");
    assert.match(JSON.parse(out.stdout)[0].reason, new RegExp(`the project's commit ${code} landed`));
    const [entry] = json(run(dir, "list"));
    assert.deepEqual([entry.status, entry.landedCode], ["failed", code]);
    assert.deepEqual(json(run(dir, "prune")), [], "prune keeps an entry whose companion has not landed");
    rmSync(hook);
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(g(dir, "rev-parse", "--short", "HEAD"), code, "the project's side skipped");
    assert.equal(g(selo, "log", "-1", "--format=%B"), `feat(x): two\n\nSpec: todo +BR-02\n\nCode: ${code}`);
    assert.deepEqual(json(run(dir, "list")), []);
  }));

test("detached: the project's commit carries no body in selo's format", () =>
  withDetached(({ dir, wt, g, land }) => {
    writeFileSync(join(wt, "api", "index.js"), "export default 3;\n");
    g(wt, "commit", "-q", "-am", "Add the third value", "-m", "Business decisions: x.\n\nSpec: todo +BR-02");
    json(run(dir, "add", wt, "--base", "main"));
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
    assert.equal(g(dir, "log", "-1", "--format=%B"), "Add the third value");
  }));

test("detached: a dirty companion worktree is kept after the landing", () =>
  withDetached(({ dir, wt, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    writeFileSync(join(wt, ".selo", "notes.md"), "uncommitted\n");
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.match(r.worktreeRemoval, /^kept: companion worktree/);
    assert.ok(existsSync(join(wt, ".selo", "notes.md")));
  }));

test("detached: a worktree folder already gone, both branches deleted (-D: the companion's work landed)", () =>
  withDetached(({ dir, selo, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    rmSync(wt, { recursive: true, force: true });
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.worktreeRemoval, "removed: branch (worktree folder already gone)");
    assert.deepEqual([g(dir, "branch", "--list", "wt"), g(selo, "branch", "--list", "wt")], ["", ""]);
    assert.equal(g(selo, "worktree", "list", "--porcelain").match(/^worktree /gm).length, 1, "the stale companion record pruned");
  }));

test("detached: a companion branch that adds nothing goes with -d once the work landed", () =>
  withDetached(
    ({ dir, selo, wt, g, land }) => {
      const e = json(run(dir, "add", wt, "--base", "main"));
      assert.equal(e.companion, null);
      assert.equal(json(land("wt", "--yes"))[0].worktreeRemoval, "removed: worktree and branch");
      assert.equal(g(selo, "branch", "--list", "wt"), "", "-d: merged, nothing more");
    },
    { companion: false },
  ));

test("detached: resync with the companion worktree gone says so; land refuses a companion's entry in a checkout no longer detached", () =>
  withDetached(async ({ dir, selo, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    g(selo, "worktree", "remove", "--force", join(wt, ".selo"));
    const out = run(dir, "resync", "wt");
    assert.equal(out.status, 1);
    assert.match(out.stderr, /companion worktree .* is gone: `landing\.mjs companion/);
    const { renameSync } = await import("node:fs");
    renameSync(join(selo, "selo.yaml"), join(selo, "selo.yaml.off"));
    const off = land("wt", "--yes");
    assert.equal(off.status, 1);
    assert.match(JSON.parse(off.stdout)[0].reason, /no detached project/);
  }));

test("detached: companion refuses to reuse an old companion branch holding work when the project's branch is new", async () => {
  const { detachedProject, git: g } = await import("./fixtures/detached.mjs");
  const { dir, home: selo } = detachedProject();
  try {
    g(selo, "branch", "old", "refs/heads/main");
    g(selo, "worktree", "add", "-q", join(dir, "..", `${basename(dir)}-tmp`), "old");
    const tmp = join(dir, "..", `${basename(dir)}-tmp`);
    writeFileSync(join(tmp, "stale.md"), "x\n");
    g(tmp, "add", ".");
    g(tmp, "commit", "-q", "-m", "stale");
    g(selo, "worktree", "remove", tmp);
    const wt = join(dir, ".claude", "worktrees", "old");
    g(dir, "worktree", "add", "-q", wt, "-b", "old", "refs/heads/main");
    const out = run(wt, "companion", ".");
    assert.equal(out.status, 1);
    assert.match(out.stderr, /branch old already holds 1 commit/);
    writeFileSync(join(wt, "api", "index.js"), "export default 9;\n");
    g(wt, "commit", "-q", "-am", "Resumed work");
    assert.equal(json(run(wt, "companion", ".")).action, "added on its branch", "the same work resumed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A shared companion (`project` BR-28): the project's folder `d/` of the clone `.selo/`, on its branch `d/main`; a
// worktree `wt` whose companion branch, made from `d/main`, adds the fragment and a spec under `d/`.
const withShared = async (fn) => {
  const { sharedProject, sharedWorktree, git: g } = await import("./fixtures/detached.mjs");
  const { dir, companion: selo, remote } = sharedProject();
  const home = join(dir, "..", `${basename(dir)}-claude-home`);
  try {
    const wt = sharedWorktree(dir, "wt");
    writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
    g(wt, "commit", "-q", "-am", "Add the second value");
    mkdirSync(join(wt, ".selo", "d", ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(wt, ".selo", "d", ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
    writeFileSync(join(wt, ".selo", "d", ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n");
    g(join(wt, ".selo"), "add", ".");
    g(join(wt, ".selo"), "commit", "-q", "-m", "feat(x): two", "-m", "Spec: todo +BR-02");
    mkdirSync(join(home, "sessions"), { recursive: true });
    await fn({ dir, selo, remote, wt, g, land: (...args) => landRun(dir, home, ...args) });
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
};

test("shared companion: companion branches from {folder}/main, add reads the folder's fragment, land commits both with Code:", () =>
  withShared(({ dir, selo, wt, g, land }) => {
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD^"), g(selo, "rev-parse", "refs/heads/d/main"));
    const e = json(run(dir, "add", wt, "--base", "main"));
    assert.deepEqual(e.companion.files, ["d/.planning/changelog.d/wt.md", "d/.planning/domain/todo.md"], "diffed against d/main");
    assert.equal(e.changelog, "Ajouté — X.");
    const [dry] = json(land("wt"));
    assert.equal(dry.action, "would land", dry.reason);
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed");
    const code = g(dir, "rev-parse", "--short", "HEAD");
    assert.equal(g(selo, "branch", "--show-current"), "d/main");
    assert.equal(g(selo, "log", "-1", "--format=%s%n%b"), `feat(x): two\nSpec: todo +BR-02\n\nCode: ${code}`);
    assert.match(readFileSync(join(selo, "d", ".planning", "changelog.md"), "utf8"), /- Ajouté — X\./, "folded in the folder's changelog");
    assert.ok(!existsSync(join(selo, "d", ".planning", "changelog.d", "wt.md")));
    assert.deepEqual(g(selo, "ls-tree", "-r", "--name-only", "HEAD").split(/\r?\n/).filter((f) => !f.startsWith("d/")), [], "the branch holds its folder only");
    assert.equal(g(selo, "branch", "--list", "wt"), "");
    assert.ok(g(selo, "branch", "-a").includes("remotes/origin/other/main"), "another project's branch untouched");
  }));

test("shared companion: resync merges {folder}/main into the companion's branch; prune keeps the entry until the companion landed", () =>
  withShared(({ dir, selo, wt, g }) => {
    json(run(dir, "add", wt, "--base", "main"));
    writeFileSync(join(selo, "d", ".planning", "ideas.md"), "# Ideas\n");
    g(selo, "add", "d/.planning/ideas.md");
    g(selo, "commit", "-q", "-m", "docs(y): idea");
    assert.deepEqual(json(run(dir, "prune")), []);
    const e = json(run(dir, "resync", "wt"));
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD^"), g(selo, "rev-parse", "HEAD"), "squashed onto d/main");
    assert.equal(e.companion.sha, g(join(wt, ".selo"), "rev-parse", "--short", "HEAD"));
  }));

test("folder: a free name passes; taken by a branch of its name or under it, or by its folder on a branch, the refusal names where", async () => {
  const { sharedProject, git: g } = await import("./fixtures/detached.mjs");
  const { dir, remote } = sharedProject();
  const clone = join(dir, ".fresh");
  try {
    g(dir, "clone", "-q", remote, clone);
    assert.deepEqual(json(run(dir, "folder", clone, "cookies")), { folder: "cookies", action: "free" });
    const branch = run(dir, "folder", clone, "other");
    assert.equal(branch.status, 1);
    assert.match(branch.stderr, /the folder other is taken in .*: branch origin\/other\/main; name another/);
    assert.match(run(dir, "folder", clone, "old").stderr, /old\/ on branch main;/);
    assert.match(run(dir, "folder", join(dir, ".selo"), "d").stderr, /branch d\/main/, "the clone's own branch");
    assert.match(run(dir, "folder", clone, "main").stderr, /the folder main is taken in .*: branch main; name another/, "a branch of that very name");
    for (const bad of ["a/b", ".hidden", "a b"]) assert.match(run(dir, "folder", clone, bad).stderr, /is no folder name/, bad);
    const empty = join(dir, ".empty");
    g(dir, "init", "-q", "-b", "main", empty);
    assert.equal(json(run(dir, "folder", empty, "cookies")).action, "free", "no branch: nothing to compare");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A home in the vault (`project` BR-37): the project's folder `Artefacts/d/` of the vault, on its branch `main`; a
// worktree `wt` whose vault worktree, on `d/wt`, adds the fragment and a spec under `Artefacts/d/`.
const withVault = async (fn) => {
  const { vaultProject, vaultWorktree, git: g } = await import("./fixtures/detached.mjs");
  const { parent, dir, vault } = vaultProject();
  const home = join(parent, "claude-home");
  try {
    const wt = vaultWorktree(dir, vault, "wt");
    writeFileSync(join(wt, "api", "index.js"), "export default 2;\n");
    g(wt, "commit", "-q", "-am", "Add the second value");
    const at = join(wt, ".selo", "Artefacts", "d");
    mkdirSync(join(at, ".planning", "changelog.d"), { recursive: true });
    writeFileSync(join(at, ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
    writeFileSync(join(at, ".planning", "domain", "todo.md"), "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n");
    g(join(wt, ".selo"), "add", ".");
    g(join(wt, ".selo"), "commit", "-q", "-m", "feat(x): two", "-m", "Spec: todo +BR-02");
    mkdirSync(join(home, "sessions"), { recursive: true });
    await fn({ dir, vault, wt, g, land: (...args) => landRun(dir, home, ...args) });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
};

test("vault: home makes Artefacts/{folder} and records it in the git folder; a taken folder, a bad name, a non-checkout refused; --existing records a cloned home", async () => {
  const { vaultProject, git: g } = await import("./fixtures/detached.mjs");
  const { parent, dir, vault } = vaultProject();
  try {
    const record = join(g(dir, "rev-parse", "--path-format=absolute", "--git-common-dir"), "selo", "home.json");
    rmSync(record);
    const taken = run(dir, "home", vault, "other");
    assert.equal(taken.status, 1);
    assert.match(taken.stderr, /the folder Artefacts\/other is taken in .*: name another/);
    for (const bad of ["a/b", ".hidden", "a b"]) assert.match(run(dir, "home", vault, bad).stderr, /is no folder name/, bad);
    assert.match(run(dir, "home", vault, "main").stderr, /the folder main is taken in .*: branch main; name another/, "a vault branch named the folder");
    g(vault, "branch", "lab/notes");
    assert.match(run(dir, "home", vault, "lab").stderr, /the folder lab is taken in .*: branch lab\/notes/, "a vault branch under the folder");
    assert.ok(!existsSync(join(vault, "Artefacts", "main")) && !existsSync(join(vault, "Artefacts", "lab")));
    assert.match(run(dir, "home", join(vault, "Artefacts"), "cookies").stderr, /is no git checkout's top/);
    assert.match(run(dir, "home", join(parent, "nowhere"), "cookies").stderr, /is no git checkout's top/);
    assert.ok(!existsSync(record), "nothing recorded on a refusal");
    const made = json(run(dir, "home", vault, "cookies"));
    assert.deepEqual([made.folder, made.action], ["cookies", "made"]);
    assert.ok(existsSync(join(vault, "Artefacts", "cookies")));
    assert.deepEqual(JSON.parse(readFileSync(record, "utf8")), { vault: vault.replace(/\\/g, "/"), folder: "cookies" });
    assert.equal(json(run(dir, "home", vault, "cookies")).action, "exists");
    assert.match(run(dir, "home", vault, "d").stderr, /already records its home in .*Artefacts\/cookies/);
    rmSync(record);
    assert.match(run(dir, "home", vault, "cookies", "--existing").stderr, /holds no selo\.yaml/);
    assert.equal(json(run(dir, "home", vault, "d", "--existing")).action, "recorded", "the same project on a second machine");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("vault: companion adds the vault's worktree on {folder}/{branch} from the vault's branch", async () => {
  const { vaultProject, git: g } = await import("./fixtures/detached.mjs");
  const { parent, dir, vault } = vaultProject();
  try {
    const wt = join(dir, ".claude", "worktrees", "feat");
    g(dir, "worktree", "add", "-q", wt, "-b", "feat", "refs/heads/main");
    const added = json(run(wt, "companion", "."));
    assert.deepEqual([added.branch, added.action], ["d/feat", "added"]);
    assert.equal(g(join(wt, ".selo"), "branch", "--show-current"), "d/feat");
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD"), g(vault, "rev-parse", "refs/heads/main"));
    assert.ok(existsSync(join(wt, ".selo", "Artefacts", "d", "selo.yaml")));
    assert.equal(json(run(dir, "companion", wt)).action, "exists");
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

test("vault: add records the vault's commit, land commits the project's squash then the vault's with Code:, both worktrees and branches removed", () =>
  withVault(({ dir, vault, wt, g, land }) => {
    const e = json(run(dir, "add", wt, "--base", "main"));
    assert.deepEqual([e.companion.branch, e.companion.files], ["d/wt", ["Artefacts/d/.planning/changelog.d/wt.md", "Artefacts/d/.planning/domain/todo.md"]]);
    assert.equal(e.changelog, "Ajouté — X.");
    writeFileSync(join(vault, "Daily", "note.md"), "# A LifeOS note, edited\n");
    assert.equal(json(land("wt"))[0].action, "would land");
    const [r] = json(land("wt", "--yes"));
    assert.equal(r.action, "landed", r.reason);
    const code = g(dir, "rev-parse", "--short", "HEAD");
    assert.equal(g(vault, "branch", "--show-current"), "main");
    assert.equal(g(vault, "log", "-1", "--format=%s%n%b"), `feat(x): two\nSpec: todo +BR-02\n\nCode: ${code}`);
    assert.match(readFileSync(join(vault, "Artefacts", "d", ".planning", "changelog.md"), "utf8"), /- Ajouté — X\./, "folded in the folder's changelog");
    assert.ok(g(vault, "show", "--name-only", "--format=", "HEAD").split(/\r?\n/).every((f) => f.startsWith("Artefacts/d/")), "the folder's files only");
    assert.equal(g(vault, "status", "--porcelain"), "M Daily/note.md", "the LifeOS edit left alone");
    assert.equal(r.worktreeRemoval, "removed: worktree and branch");
    assert.deepEqual([g(dir, "branch", "--list", "wt"), g(vault, "branch", "--list", "d/wt")], ["", ""]);
  }));

test("vault: land refuses a vault on no branch or mid-merge, exit 3, nothing landed; the next land lands it", () =>
  withVault(({ dir, vault, wt, g, land }) => {
    json(run(dir, "add", wt, "--base", "main"));
    const before = [g(dir, "rev-parse", "HEAD"), g(vault, "rev-parse", "HEAD")];
    g(vault, "checkout", "-q", "--detach");
    const off = land("wt", "--yes");
    assert.equal(off.status, 3, off.stderr);
    assert.match(JSON.parse(off.stdout)[0].reason, /the vault .* is on no branch/);
    g(vault, "checkout", "-q", "main");
    const gitDir = g(vault, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(gitDir, "MERGE_HEAD"), `${before[1]}\n`);
    const mid = land("wt");
    assert.equal(mid.status, 3, mid.stderr);
    assert.match(JSON.parse(mid.stdout)[0].reason, /the vault .* is mid-merge/);
    assert.deepEqual([g(dir, "rev-parse", "HEAD"), g(vault, "rev-parse", "HEAD")], before, "nothing landed");
    rmSync(join(gitDir, "MERGE_HEAD"));
    assert.equal(json(land("wt", "--yes"))[0].action, "landed");
  }));

test("vault: resync merges the vault's branch into {folder}/{branch} and squashes it again", () =>
  withVault(({ dir, vault, wt, g }) => {
    json(run(dir, "add", wt, "--base", "main"));
    writeFileSync(join(vault, "Daily", "other.md"), "# Another note\n");
    g(vault, "add", "Daily/other.md");
    g(vault, "commit", "-q", "-m", "vault: sync");
    const e = json(run(dir, "resync", "wt"));
    assert.equal(g(join(wt, ".selo"), "rev-parse", "HEAD^"), g(vault, "rev-parse", "HEAD"), "squashed onto the vault's main");
    assert.equal(g(join(wt, ".selo"), "branch", "--show-current"), "d/wt");
    assert.equal(e.companion.sha, g(join(wt, ".selo"), "rev-parse", "--short", "HEAD"));
  }));
