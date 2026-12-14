import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

test("add stores the review its work asks, with its points; null when never given", () =>
  withRepo(({ main, wt }) => {
    assert.equal(json(run(main, "add", wt, "--base", "main")).review, null);
    const e = json(run(main, "add", wt, "--base", "main", "--review", "functional+code — two choices taken alone, a migration", "--review-point", "Sort by date", "--review-point", "Hide archived"));
    assert.deepEqual(e.review, { kind: "functional+code", reason: "two choices taken alone, a migration", points: ["Sort by date", "Hide archived"] });
    const plan = json(run(main, "add", wt, "--base", "main", "--review", "plan"));
    assert.deepEqual(plan.review, { kind: "plan", reason: null, points: [] }, "a reason is optional, null as the export's; a new review replaces the points");
  }));

test("add reads the Review line with a hyphen or an en dash as footer.mjs does; an empty reason is null", () =>
  withRepo(({ main, wt }) => {
    assert.deepEqual(json(run(main, "add", wt, "--base", "main", "--review", "code - a migration")).review, { kind: "code", reason: "a migration", points: [] });
    assert.deepEqual(json(run(main, "add", wt, "--base", "main", "--review", "functional – a choice taken alone")).review, { kind: "functional", reason: "a choice taken alone", points: [] });
    assert.deepEqual(json(run(main, "add", wt, "--base", "main", "--review", "none —")).review, { kind: "none", reason: null, points: [] });
  }));

test("a re-register keeps the review when no flag is given; a second pass's review replaces it, none included", () =>
  withRepo(({ main, wt }) => {
    json(run(main, "add", wt, "--base", "main", "--review", "functional — a choice taken alone", "--review-point", "Sort by date"));
    git(wt, "commit", "-q", "--allow-empty", "-m", "feat(x): two");
    assert.deepEqual(json(run(main, "add", wt, "--base", "main")).review, { kind: "functional", reason: "a choice taken alone", points: ["Sort by date"] });
    git(wt, "commit", "-q", "--allow-empty", "-m", "feat(x): three");
    assert.deepEqual(json(run(main, "add", wt, "--base", "main", "--review", "none — corrections applied, nothing left to check")).review, { kind: "none", reason: "corrections applied, nothing left to check", points: [] });
  }));

test("add refuses an unknown review kind, or points without a review: exit 2, nothing registered", () =>
  withRepo(({ main, wt }) => {
    for (const args of [["--review", "maybe — why not"], ["--review-point", "Sort by date"], ["--review"]]) {
      const out = run(main, "add", wt, "--base", "main", ...args);
      assert.equal(out.status, 2, args.join(" "));
    }
    assert.deepEqual(json(run(main, "list")), []);
  }));

test("add refuses a --base settings.mjs would not read as a branch: nothing registered", () =>
  withRepo(({ main, wt }) => {
    for (const base of ["main;rm -rf x", "$(x)", "-f", "a..b"]) {
      const out = run(main, "add", wt, "--base", base);
      assert.notEqual(out.status, 0, base);
      assert.match(out.stderr, /not a branch name/, base);
    }
    assert.deepEqual(json(run(main, "list")), []);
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
    json(run(main, "add", wt, "--base", "main", "--changelog", "Added — x.", "--review", "functional — a choice taken alone", "--review-point", "Sort by date"));
    writeFileSync(join(main, "d.txt"), "d\n");
    git(main, "add", "d.txt");
    git(main, "commit", "-q", "-m", "base moved");
    const out = runEnv(main, "resync", "wt", "--note", "Resynced after the base moved.");
    assert.equal(out.status, 0, out.stderr);
    const e = JSON.parse(out.stdout);
    assert.equal(e.sha, git(wt, "rev-parse", "--short", "HEAD").stdout.trim());
    assert.equal(e.changelog, "Added — x.", "kept");
    assert.deepEqual(e.review, { kind: "functional", reason: "a choice taken alone", points: ["Sort by date"] }, "kept");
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

// A target branch `develop` (`session` BR-90), held by the checkout `dev`, made from main as it stands.
const withTarget = (t) => {
  const dev = join(t.dir, "dev");
  assert.equal(git(t.main, "worktree", "add", "-q", dev, "-b", "develop", "refs/heads/main").status, 0);
  return dev;
};

test("land: an entry on a target branch lands from the checkout holding it, refused from the base's", () =>
  withLand((t) => {
    const { main, wt, home, land } = t;
    const dev = withTarget(t);
    json(run(main, "add", wt, "--base", "develop"));
    const mainHead = head(main);
    const refused = land("wt", "--yes");
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /run from the checkout of develop, not main/);
    assert.equal(statusOf(main), "ready");
    const [r] = json(landRun(dev, home, "wt", "--yes"));
    assert.equal(r.action, "landed");
    assert.equal(git(dev, "log", "-1", "--format=%s").stdout.trim(), "feat(x): one");
    assert.ok(existsSync(join(dev, "b.txt")));
    assert.equal(head(main), mainHead, "the base branch never moves");
    assert.deepEqual(json(run(main, "list")), []);
  }));

test("land --yes on a target branch runs no land command: the version is the base branch's", () =>
  withLandCommand((t) => {
    const { main, wt, home } = t;
    const dev = withTarget(t);
    json(run(main, "add", wt, "--base", "develop"));
    assert.deepEqual(json(landRun(dev, home, "wt"))[0].land, []);
    assert.equal(json(landRun(dev, home, "wt", "--yes"))[0].action, "landed");
    assert.equal(git(dev, "show", "HEAD:plg/version.txt").stdout, "1");
    assert.equal(git(dev, "show", "HEAD:plg/changelog.d/wt.md").stdout, "minor: x\n", "the fragment rides to the base");
    assert.equal(git(dev, "status", "--porcelain").stdout, "");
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
