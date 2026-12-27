import "./long-temp.mjs";
// The test queue (rules-under-test.md): a registered branch freed, tested in the main checkout and
// registered again from there. Temporary repositories only, a bare `origin` whose refs never move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { joinSpecs } from "../scripts/landing.mjs";
import { readManifest } from "../scripts/manifest.mjs";
import { bootTime } from "../scripts/slots.mjs";
import * as fx from "./fixtures/detached.mjs";

const g = fx.git;
const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "landing.mjs");
const put = (path, text) => (mkdirSync(dirname(path), { recursive: true }), writeFileSync(path, text));
const text = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const message = (cwd, rev = "HEAD") => g(cwd, "log", "-1", "--format=%B", rev);
const SHEET = "# Todo\n\n## Rules\n\n- **BR-01** — A todo has a title.\n- **BR-02** — New.\n";
const TICKETS = ".planning/tickets.json";

// An attached project: `.planning/` tracked, Selo Ops' files in it.
const attached = () => {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-queue-")));
  const dir = join(parent, "project");
  mkdirSync(dir);
  g(dir, "init", "-q", "-b", "main");
  put(join(dir, "selo.yaml"), "name: d\nchangelog: fragments\ncomponents:\n  - {name: api, path: api}\n");
  put(join(dir, "api", "CLAUDE.md"), "```component\nkind: api\ncommands:\n  build: node -e 0\n  test: t\n```\n");
  put(join(dir, "api", "index.js"), "export default 1;\n");
  put(join(dir, ".planning", "domain", "todo.md"), SHEET.replace(/- \*\*BR-02.*\n/, ""));
  put(join(dir, ".planning", "changelog.md"), "# Changelog\n");
  put(join(dir, TICKETS), "{}\n");
  put(join(dir, ".gitignore"), ".claude/worktrees/\n");
  g(dir, "add", ".");
  g(dir, "commit", "-q", "-m", "init");
  return { parent, dir };
};
const KINDS = {
  attached,
  "own clone": () => fx.detachedProject(),
  "own clone, planning: project": () => fx.partialProject(),
  "shared clone": () => fx.sharedProject(),
  "shared clone, planning: project": () => fx.sharedProject({ planning: "project" }),
  vault: () => fx.vaultProject(),
  "vault, planning: project": () => fx.vaultProject({ planning: "project" }),
};

// A project of `kind`, its worktree `wt` registered: the project's branch adds api/index.js = 2, and the specs' side
// (the companion, or the project when it holds `.planning/`) a rule and the fragment.
const withQueue = async (kind, fn) => {
  const made = KINDS[kind]();
  const { dir } = made;
  const root = made.parent ?? dir;
  const origin = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-origin-")));
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "selo-claude-")));
  mkdirSync(join(home, "sessions"));
  const env = { ...process.env, SELO_CLAUDE_HOME: home, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", env });
  const ok = (...args) => {
    const out = run(...args);
    assert.equal(out.status, 0, `${args.join(" ")}: ${out.stdout}${out.stderr}`);
    return JSON.parse(out.stdout);
  };
  const refused = (code, ...args) => {
    const out = run(...args);
    assert.equal(out.status, code, `${args.join(" ")}: ${out.stdout}${out.stderr}`);
    return JSON.parse(out.stdout);
  };
  try {
    g(origin, "init", "-q", "--bare", "-b", "main");
    g(dir, "remote", "add", "origin", origin);
    g(dir, "push", "-q", "origin", "main");
    const originRefs = g(origin, "for-each-ref");
    const vault = made.vault ?? null;
    const shared = kind.startsWith("shared");
    const wt = join(dir, ".claude", "worktrees", "wt");
    if (vault) fx.vaultWorktree(dir, vault, "wt");
    else if (shared) fx.sharedWorktree(dir, "wt");
    else if (kind === "attached") g(dir, "worktree", "add", "-q", wt, "-b", "wt", "refs/heads/main");
    else fx.detachedWorktree(dir, "wt");
    const inProject = kind === "attached" || kind.includes("planning");
    const folder = vault ? "Artefacts/d/" : shared ? "d/" : "";
    const specs = inProject ? wt : join(wt, ".selo", folder);
    put(join(wt, "api", "index.js"), "export default 2;\n");
    put(join(specs, ".planning", "domain", "todo.md"), SHEET);
    put(join(specs, ".planning", "changelog.d", "wt.md"), "- Ajouté — X.\n");
    g(wt, "add", ".");
    g(wt, "commit", "-q", "-m", "feat: two", ...(inProject ? ["-m", "Spec: todo +BR-02"] : []));
    if (!inProject) {
      g(join(wt, ".selo"), "add", ".");
      g(join(wt, ".selo"), "commit", "-q", "-m", "feat(x): two", "-m", "Spec: todo +BR-02");
    }
    ok("add", wt, "--base", "main", "--blueprint", "b.md");
    const companion = kind === "attached" ? null : (vault ?? join(dir, ".selo"));
    await fn({ dir, wt, vault, companion, inProject, folder, home, run, ok, refused, cbranch: vault ? "d/wt" : "wt", cbase: shared ? "d/main" : "main" });
    assert.equal(g(origin, "for-each-ref"), originRefs, "nothing pushed");
  } finally {
    for (const d of [root, origin, home]) rmSync(d, { recursive: true, force: true, maxRetries: 5 });
  }
};
// The base moved while the checkout is on another branch.
const baseMovesOn = (dir) => {
  const tree = g(dir, "rev-parse", "main^{tree}");
  g(dir, "update-ref", "refs/heads/main", g(dir, "commit-tree", tree, "-p", "main", "-m", "Another change"));
};
const baseMoves = (dir, file = "api/other.js", content = "1\n") => {
  put(join(dir, file), content);
  g(dir, "add", file);
  g(dir, "commit", "-q", "-m", "Another change");
};

for (const kind of Object.keys(KINDS)) {
  test(`${kind}: freed, restored, tested with its base's commits, fixed and registered again, put back, landed`, () =>
    withQueue(kind, ({ dir, wt, vault, companion, inProject, folder, ok, refused, cbranch, cbase }) => {
      const first = ok("show", "wt");
      const freed = ok("free", "wt");
      assert.equal(freed.action, "freed");
      assert.ok(freed.freedAt);
      assert.ok(!existsSync(wt));
      assert.equal(g(dir, "rev-parse", "--short", "wt"), first.sha, "the branch kept");
      if (companion) assert.ok(g(companion, "rev-parse", `refs/heads/${cbranch}`), "the companion's branch kept");
      assert.equal(ok("free", "wt").action, "already freed");
      assert.deepEqual(ok("prune"), [], "a freed branch is not stale");

      assert.equal(ok("restore", "wt").action, "restored");
      assert.equal(ok("show", "wt").freedAt, undefined);
      assert.equal(g(wt, "branch", "--show-current"), "wt");
      if (companion) assert.equal(g(join(wt, ".selo"), "branch", "--show-current"), cbranch);
      assert.equal(ok("restore", "wt").action, "exists");

      baseMoves(dir);
      const tested = ok("test", "wt"); // frees the worktree itself
      assert.equal(tested.action, "testing");
      assert.ok(!existsSync(wt));
      assert.equal(g(dir, "branch", "--show-current"), "wt");
      assert.equal(g(dir, "rev-parse", "HEAD^"), g(dir, "rev-parse", "main"), "one commit on the base");
      assert.equal(tested.sha, g(dir, "rev-parse", "--short", "HEAD"));
      for (const k of ["worktree", "path", "branch", "subject", "body", "changelog", "blueprint", "readyAt", "files"]) assert.deepEqual(tested[k], first[k], k);
      assert.ok(tested.freedAt);
      if (vault) {
        assert.equal(g(vault, "branch", "--show-current"), "main", "the vault never switches");
        assert.equal(existsSync(join(dir, ".selo")), !inProject);
        assert.equal(readManifest(dir, { env: {} }).home, inProject ? join(vault, "Artefacts", "d") : join(dir, ".selo", "Artefacts", "d"));
      } else if (companion) assert.equal(g(companion, "branch", "--show-current"), cbranch);
      assert.equal(ok("test", "wt").sha, tested.sha, "a second run changes nothing");
      assert.match(refused(1, "restore", "wt").reason, /under test/);

      put(join(dir, "api", "index.js"), "export default 3;\n");
      g(dir, "commit", "-q", "-am", "fix the value", ...(inProject ? ["-m", "Spec: todo ~BR-01"] : []));
      if (!inProject) {
        put(join(dir, ".selo", folder, "rules", "memory.md"), "# Memory\n");
        g(join(dir, ".selo"), "add", ".");
        g(join(dir, ".selo"), "commit", "-q", "-m", "fix", "-m", "Spec: todo ~BR-01");
      }
      const again = ok("add", dir, "--base", "main");
      for (const k of ["worktree", "path", "subject", "changelog", "blueprint", "readyAt"]) assert.deepEqual(again[k], first[k], k);
      assert.notEqual(again.sha, tested.sha);
      assert.equal(g(dir, "rev-parse", "HEAD^"), g(dir, "rev-parse", "main"));
      const specs = inProject ? again : again.companion;
      assert.equal(specs.body, "Spec: todo +BR-02 ~BR-01");
      if (!inProject) {
        assert.equal(again.body, "", "nothing of selo in the team's commit");
        assert.equal(again.companion.subject, "feat(x): two");
        assert.equal(g(join(dir, ".selo"), "rev-parse", "HEAD^"), g(companion, "rev-parse", `refs/heads/${cbase}`));
      }

      assert.equal(ok("untest", "wt").action, "untested");
      assert.equal(g(dir, "branch", "--show-current"), "main");
      if (companion) assert.equal(g(companion, "branch", "--show-current"), cbase);
      if (vault) assert.ok(!existsSync(join(dir, ".selo")));
      assert.equal(ok("untest", "wt").action, "already on the base");
      const [landed] = ok("land", "wt", "--yes");
      assert.equal(landed.action, "landed");
      assert.equal(text(join(dir, "api", "index.js")), "export default 3;\n");
      assert.equal(g(dir, "log", "-1", "--format=%s"), "feat: two");
      assert.equal(g(dir, "branch", "--list", "wt"), "");
      if (companion) assert.equal(g(companion, "branch", "--list", cbranch), "");
      assert.equal(g(dir, "status", "--porcelain"), "");
    }));
}

test("free: never with a change not committed, in the project nor its companion, each named", () =>
  withQueue("own clone", ({ dir, wt, refused, ok }) => {
    put(join(wt, "api", "new é.js"), "1\n");
    put(join(wt, ".selo", "selo.yaml"), text(join(wt, ".selo", "selo.yaml")) + "# x\n");
    rmSync(join(wt, "api", "CLAUDE.md"));
    const out = refused(5, "free", "wt");
    assert.deepEqual(out.files, [{ file: "api/CLAUDE.md", change: "deleted" }, { file: "api/new é.js", change: "new" }, { file: ".selo/selo.yaml", change: "modified" }]);
    assert.equal(refused(5, "test", "wt").files.length, 3, "nor taken by a test");
    assert.equal(g(dir, "branch", "--show-current"), "main");
    assert.ok(existsSync(join(wt, ".selo")));
    assert.equal(ok("show", "wt").freedAt, undefined);
  }));

test("free: a live session, a foreign lock, a live run, a moved branch keep the worktree, the reason said; a dead session's lock goes", () =>
  withQueue("attached", ({ dir, wt, home, refused, ok }) => {
    const session = join(home, "sessions", "1.json");
    writeFileSync(session, JSON.stringify({ pid: process.pid, cwd: wt }));
    assert.match(refused(1, "free", "wt").reason, /a live Claude session/);
    assert.match(refused(1, "test", "wt").reason, /a live Claude session/);
    assert.equal(g(dir, "branch", "--show-current"), "main");
    rmSync(session);
    g(dir, "worktree", "lock", "--reason", "mine", wt);
    assert.match(refused(1, "free", "wt").reason, /lock not Claude Code's \(mine\)/);
    g(dir, "worktree", "unlock", wt);
    const slot = join(dir, ".git", "selo", "slots", "1.json");
    put(slot, JSON.stringify({ slot: 1, root: ok("show", "wt").path, pid: process.pid, boot: bootTime() }));
    assert.match(refused(1, "free", "wt").reason, /its app runs/);
    rmSync(slot);
    const sha = g(wt, "rev-parse", "HEAD");
    g(wt, "commit", "-q", "--allow-empty", "-m", "more");
    assert.match(refused(4, "free", "wt").reason, /moved/);
    g(wt, "reset", "-q", "--hard", sha);
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    g(dir, "worktree", "lock", "--reason", `claude session x (pid ${dead})`, wt);
    assert.equal(ok("free", "wt").action, "freed");
    assert.equal(refused(6, "free", "nope").action, "refused");
  }));

test("test: refused with nothing changed on another branch, from a worktree, or with files not committed, new ones included", () =>
  withQueue("attached", ({ dir, wt, refused, ok }) => {
    g(dir, "switch", "-q", "-c", "elsewhere");
    assert.match(refused(1, "test", "wt").reason, /run from the checkout of main, not elsewhere/);
    g(dir, "switch", "-q", "main");
    const out = spawnSync(process.execPath, [script, "test", "wt"], { cwd: wt, encoding: "utf8" });
    assert.equal(out.status, 1);
    assert.match(out.stderr, /run from the main checkout/);
    put(join(dir, "api", "index.js"), "export default 9;\n");
    put(join(dir, "notes.txt"), "n\n");
    assert.deepEqual(refused(5, "test", "wt").files, [{ file: "api/index.js", change: "modified" }, { file: "notes.txt", change: "new" }]);
    assert.ok(existsSync(wt), "the worktree not freed");
    assert.equal(g(dir, "branch", "--show-current"), "main");
    assert.equal(text(join(dir, "api", "index.js")), "export default 9;\n");
    assert.equal(ok("show", "wt").freedAt, undefined);
  }));

test("Selo Ops' own files are carried both ways, staged or not, never in the work's commit; one the branch holds otherwise blocks", () =>
  withQueue("attached", ({ dir, wt, refused, ok }) => {
    put(join(dir, TICKETS), '{"a":1}\n');
    put(join(dir, ".planning", "todo.md"), "# To do\n");
    g(dir, "add", ".planning/todo.md");
    const tested = ok("test", "wt");
    assert.ok(!tested.files.some((f) => /tickets|todo\.md$/.test(f) && !f.includes("domain")));
    put(join(dir, TICKETS), '{"a":2}\n');
    g(dir, "add", TICKETS);
    put(join(dir, "api", "index.js"), "export default 3;\n");
    g(dir, "commit", "-q", "--only", "-m", "fix", "--", "api/index.js");
    assert.deepEqual(ok("add", dir, "--base", "main").files, tested.files);
    ok("untest", "wt");
    assert.equal(text(join(dir, TICKETS)), '{"a":2}\n');
    assert.equal(text(join(dir, ".planning", "todo.md")), "# To do\n");
    ok("restore", "wt");
    put(join(wt, TICKETS), '{"b":1}\n');
    g(wt, "commit", "-q", "-am", "tickets");
    ok("add", wt, "--base", "main");
    assert.deepEqual(refused(5, "test", "wt").files, [{ file: TICKETS, change: "modified" }]);
    assert.equal(g(dir, "branch", "--show-current"), "main");
  }));

test("test: a conflict leaves the checkout on the branch mid-merge, a second run concludes it; untest refuses it meanwhile", () =>
  withQueue("attached", ({ dir, refused, ok }) => {
    baseMoves(dir, "api/index.js", "export default 7;\n");
    const out = refused(3, "test", "wt");
    assert.deepEqual([out.action, out.conflicts], ["conflict", ["api/index.js"]]);
    assert.equal(g(dir, "branch", "--show-current"), "wt");
    assert.equal(refused(3, "test", "wt").action, "conflict");
    assert.equal(refused(3, "untest", "wt").action, "conflict");
    assert.equal(refused(3, "add", dir, "--base", "main").action, "conflict");
    put(join(dir, "api", "index.js"), "export default 72;\n");
    g(dir, "add", "api/index.js");
    put(join(dir, "stray.txt"), "s\n");
    assert.deepEqual(refused(5, "test", "wt").files, [{ file: "stray.txt", change: "new" }]);
    rmSync(join(dir, "stray.txt"));
    const e = ok("test", "wt");
    assert.equal(message(dir), "feat: two\n\nSpec: todo +BR-02");
    assert.equal(g(dir, "rev-parse", "HEAD^"), g(dir, "rev-parse", "main"));
    assert.equal(e.sha, g(dir, "rev-parse", "--short", "HEAD"));
  }));

test("untest --abort: an update under way undone, on either side, the branch as registered", () =>
  withQueue("own clone", ({ dir, companion, refused, ok }) => {
    const { sha, companion: c } = ok("show", "wt");
    baseMoves(dir);
    put(join(companion, ".planning", "domain", "todo.md"), SHEET.replace("New", "Other"));
    g(companion, "commit", "-q", "-am", "theirs");
    assert.deepEqual(refused(3, "test", "wt").conflicts, [".selo/.planning/domain/todo.md"]);
    put(join(companion, ".planning", "domain", "todo.md"), SHEET.replace("New", "Both"));
    put(join(dir, "half.js"), "1\n");
    assert.deepEqual(refused(5, "untest", "wt", "--abort").files, [{ file: "half.js", change: "new" }]);
    assert.ok(existsSync(join(companion, ".git", "MERGE_HEAD")), "nothing undone on a refusal");
    rmSync(join(dir, "half.js"));
    assert.equal(ok("untest", "wt", "--abort").action, "untested");
    assert.deepEqual([g(dir, "branch", "--show-current"), g(companion, "branch", "--show-current")], ["main", "main"]);
    assert.deepEqual([g(dir, "rev-parse", "--short", "wt"), g(companion, "rev-parse", "--short", "wt")], [sha, c.sha]);
    assert.deepEqual([g(dir, "status", "--porcelain"), g(companion, "status", "--porcelain")], ["", ""]);
  }));

test("untest: files not committed are named, in the vault's worktree too, nothing changed; a leftover folder at .selo refuses the test", () =>
  withQueue("vault", ({ dir, vault, refused, ok }) => {
    put(join(dir, ".selo", "x.txt"), "x\n");
    assert.match(refused(1, "test", "wt").reason, /\.selo is already there/);
    rmSync(join(dir, ".selo"), { recursive: true });
    ok("test", "wt");
    put(join(dir, "api", "index.js"), "export default 4;\n");
    put(join(dir, ".selo", "Artefacts", "d", "n.md"), "n\n");
    assert.deepEqual(refused(5, "untest", "wt").files, [{ file: "api/index.js", change: "modified" }, { file: ".selo/Artefacts/d/n.md", change: "new" }]);
    assert.deepEqual(refused(5, "add", dir, "--base", "main").files.length, 2, "nor registered without them");
    assert.equal(g(dir, "branch", "--show-current"), "wt");
    assert.ok(existsSync(join(dir, ".selo", "Artefacts", "d", "selo.yaml")));
    assert.equal(g(vault, "branch", "--show-current"), "main");
  }));

test("a fix committed as one new commit in place of the work's keeps the work's message; one that undoes the work leaves an empty entry", () =>
  withQueue("attached", ({ dir, ok }) => {
    ok("test", "wt");
    g(dir, "reset", "-q", "--soft", "main");
    put(join(dir, "api", "index.js"), "export default 5;\n");
    g(dir, "add", "api/index.js");
    g(dir, "commit", "-q", "-m", "fix: other subject", "-m", "Spec: todo ~BR-01");
    ok("add", dir, "--base", "main");
    assert.equal(message(dir), "feat: two\n\nSpec: todo +BR-02 ~BR-01");
    g(dir, "rm", "-q", "-r", "--cached", ".");
    g(dir, "checkout", "-q", "main", "--", ".");
    g(dir, "clean", "-qfd", ".planning");
    g(dir, "commit", "-q", "-m", "undo");
    assert.deepEqual(ok("add", dir, "--base", "main").files, []);
    assert.equal(g(dir, "rev-parse", "HEAD"), g(dir, "rev-parse", "main"));
  }));

test("a commit hook that refuses the squash leaves the fix's commits on the branch", () =>
  withQueue("attached", ({ dir, refused, ok }) => {
    ok("test", "wt");
    put(join(dir, "api", "index.js"), "export default 3;\n");
    g(dir, "commit", "-q", "-am", "fix");
    const head = g(dir, "rev-parse", "HEAD");
    writeFileSync(join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho no >&2\nexit 1\n", { mode: 0o755 });
    refused(1, "add", dir, "--base", "main");
    assert.equal(g(dir, "rev-parse", "HEAD"), head);
    assert.equal(g(dir, "status", "--porcelain"), "");
  }));

test("a companion-only work: freed and restored on its own branch, a fix's code joins it with its own message", async () => {
  await withQueue("own clone", ({ dir, wt, ok }) => {
    g(wt, "reset", "-q", "--hard", "main");
    assert.deepEqual(ok("add", wt, "--base", "main").files, []);
    ok("free", "wt");
    ok("restore", "wt"); // a companion's work alone is its own branch's, not an earlier one's
    ok("test", "wt");
    put(join(dir, "api", "index.js"), "export default 3;\n");
    g(dir, "commit", "-q", "-am", "Fix the value");
    const e = ok("add", dir, "--base", "main");
    assert.deepEqual([e.subject, e.files, e.companion.subject], ["Fix the value", ["api/index.js"], "feat(x): two"]);
  });
});

test("resync: in the main checkout when it is on the branch; else, its worktree freed, in one made again", () =>
  withQueue("vault", ({ dir, wt, ok, run }) => {
    ok("test", "wt");
    baseMovesUnder(dir);
    const here = ok("resync", "wt", "--note", "Kept both.");
    assert.ok(!existsSync(wt));
    assert.equal(g(dir, "rev-parse", "HEAD^"), g(dir, "rev-parse", "main"));
    assert.equal(here.companion.body, "Spec: todo +BR-02\n\nKept both.");
    assert.equal(here.body, "", "no selo note in the team's commit");
    ok("untest", "wt");
    baseMoves(dir, "api/third.js");
    const e = ok("resync", "wt");
    assert.equal(e.freedAt, undefined);
    assert.equal(g(wt, "rev-parse", "HEAD^"), g(dir, "rev-parse", "main"));
    assert.equal(g(join(wt, ".selo"), "branch", "--show-current"), "d/wt");
    assert.equal(run("land", "wt", "--yes").status, 0);
  }));
// The base moved by a commit made elsewhere, the main checkout being on the branch.
const baseMovesUnder = (dir) => {
  const other = join(dir, ".claude", "worktrees", "other");
  g(dir, "worktree", "add", "-q", other, "main");
  baseMoves(other);
  g(dir, "worktree", "remove", other);
};

test("land is refused while the main checkout is on a branch under test; another branch is freed and restored meanwhile", () =>
  withQueue("vault", ({ dir, vault, ok, refused, run }) => {
    const other = fx.vaultWorktree(dir, vault, "other");
    put(join(other, "o.txt"), "o\n");
    g(other, "add", ".");
    g(other, "commit", "-q", "-m", "other");
    ok("add", other, "--base", "main");
    ok("test", "wt");
    assert.match(run("land", "other", "--yes").stderr, /run from the checkout of main, not wt/);
    assert.match(refused(1, "test", "other").reason, /not wt/);
    ok("free", "other");
    ok("restore", "other");
    assert.equal(g(join(other, ".selo"), "branch", "--show-current"), "d/other");
    assert.match(refused(1, "untest", "other").reason, /is on wt, not other/);
  }));

test("free: a folder a process still holds is freed once git forgot it, and restored after", { skip: process.platform !== "win32" }, () =>
  withQueue("attached", async ({ wt, ok }) => {
    const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: join(wt, "api"), stdio: "ignore" });
    await new Promise((r) => holder.once("spawn", r));
    assert.ok(ok("free", "wt").freedAt);
    const ended = new Promise((r) => holder.once("exit", r));
    holder.kill();
    await ended;
    assert.equal(ok("restore", "wt").action, "restored");
    assert.equal(g(wt, "status", "--porcelain"), "");
  }));

test("test: a folder still held after `free`, then a leftover of it, is no worktree to free again; landed, its branch goes", { skip: process.platform !== "win32" }, () =>
  withQueue("attached", async ({ dir, wt, ok }) => {
    const holder = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: join(wt, "api"), stdio: "ignore" });
    await new Promise((r) => holder.once("spawn", r));
    ok("free", "wt");
    assert.ok(existsSync(wt), "held");
    assert.equal(ok("free", "wt").action, "freed");
    assert.equal(ok("test", "wt").action, "testing");
    assert.equal(g(dir, "branch", "--show-current"), "wt");
    ok("untest", "wt");
    assert.match(ok("land", "wt", "--yes")[0].worktreeRemoval, /^removed: branch/);
    const ended = new Promise((r) => holder.once("exit", r));
    holder.kill();
    await ended;
  }));

test("restore: a leftover folder that kept its `.git` file is made again, never read as there", () =>
  withQueue("attached", ({ dir, wt, ok }) => {
    const link = readFileSync(join(wt, ".git"), "utf8");
    ok("free", "wt");
    put(join(wt, ".git"), link);
    assert.equal(ok("restore", "wt").action, "restored");
    assert.equal(g(wt, "branch", "--show-current"), "wt");
    ok("free", "wt");
    put(join(wt, ".git"), link);
    assert.equal(ok("test", "wt").action, "testing");
    assert.ok(!existsSync(wt));
    assert.equal(g(dir, "branch", "--show-current"), "wt");
  }));

test("add from the main checkout: a branch registered from there itself is registered as it is, never settled", () =>
  withQueue("attached", ({ dir, ok, run }) => {
    g(dir, "switch", "-q", "-c", "own");
    put(join(dir, "api", "own.js"), "1\n");
    g(dir, "add", ".");
    g(dir, "commit", "-q", "-m", "feat: own");
    ok("add", dir, "--base", "main");
    put(join(dir, "api", "own.js"), "2\n");
    g(dir, "commit", "-q", "-am", "feat: own, again");
    put(join(dir, "untracked.txt"), "x\n");
    const again = ok("add", dir, "--base", "main");
    assert.equal(again.subject, "feat: own, again");
    assert.equal(again.workSha, undefined);
    assert.equal(g(dir, "rev-list", "--count", "main..HEAD"), "2", "its commits as made");
    assert.match(run("resync", basename(dir)).stderr, /run from the checkout of main/);
  }));

test("add and test from the main checkout keep the work's own commit as `workSha`, and the review asked for the same commit", () =>
  withQueue("attached", ({ dir, wt, ok }) => {
    const first = ok("show", "wt");
    const path = join(dir, ".git", "selo", "landings", "wt.json");
    const review = { kind: "code", reason: "auth", points: [] };
    const asks = () => put(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), review }));
    ok("test", "wt");
    asks();
    assert.deepEqual(ok("add", dir, "--base", "main").review, review, "the same commit");
    baseMovesOn(dir);
    const updated = ok("test", "wt");
    assert.notEqual(updated.sha, first.sha);
    assert.equal(updated.workSha, first.sha);
    assert.equal(updated.review, undefined, "a new commit asks its own");
    put(join(dir, "api", "index.js"), "export default 3;\n");
    g(dir, "commit", "-q", "-am", "fix: three");
    const fixed = ok("add", dir, "--base", "main");
    assert.equal(fixed.workSha, first.sha);
    ok("untest", "wt");
    baseMoves(dir, "api/third.js");
    assert.equal(ok("resync", "wt").workSha, first.sha);
    put(join(wt, "api", "index.js"), "export default 4;\n");
    g(wt, "commit", "-q", "-am", "feat: four");
    assert.equal(ok("add", wt, "--base", "main").workSha, undefined, "its own session's commit");
  }));

test("joinSpecs: ids joined per sheet, added stays added, removed goes, none replaced, other lines kept", () => {
  assert.equal(joinSpecs("Why.\n\nSpec: home +FR-18 ~FR-03 · todo ~BR-06\n\nCo-Authored-By: x", ["Spec: home ~FR-18 -FR-03", "Spec: app +FR-01"]), "Why.\n\nSpec: home +FR-18 -FR-03 · todo ~BR-06 · app +FR-01\n\nCo-Authored-By: x");
  assert.equal(joinSpecs("Spec: none (look)", ["Spec: home ~FR-01"]), "Spec: home ~FR-01");
  assert.equal(joinSpecs("Spec: none (look)", ["Spec: none (fix)", ""]), "Spec: none (look)");
  assert.equal(joinSpecs("Spec: home +FR-18", ["Spec: home -FR-18"]), "Spec: none (added, then removed)");
  assert.equal(joinSpecs("Why.", ["Spec: home ~FR-01"]), "Why.\n\nSpec: home ~FR-01");
});
