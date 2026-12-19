import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createGitDiffReader } from "../../src/features/sessions/sessions.git.js";
import { fileDiffSchema, fileSummarySchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// A real repository: the summary route runs git in the session's folder.
function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.autocrlf", "false");
  const write = (file: string, content: string | Buffer) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  const commit = (subject: string, files: Record<string, string | Buffer | null>) => {
    for (const [file, content] of Object.entries(files)) {
      if (content === null) rmSync(join(root, file));
      else write(file, content);
    }
    git("add", "-A", "--", ...Object.keys(files));
    git("commit", "-q", "-m", subject);
    return git("rev-parse", "--short", "HEAD");
  };
  return { git, write, commit, remove: (file: string) => rmSync(join(root, file)) };
}

describe("session file summary routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const getFiles = (id: string) => request(ctx.app).get(`/v1/sessions/${id}/files`);

  it("sums each touched file's lines over its recorded commits and its uncommitted part", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "src/balance.ts": "a\nb\nc\n" });
    const first = repo.commit("feat: balance", { "src/balance.ts": "a\nB\nc\nd\n" });
    const other = repo.commit("docs: readme", { "README.md": "# Ledger\n" });
    repo.write("src/balance.ts", "a\nB\nc\nd\ne\n");
    const current = buildRun({ commits: [{ sha: first, subject: "feat: balance" }, { sha: other, subject: "docs: readme" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts", "README.md"], current }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(res.status).toBe(200);
    expect(fileSummarySchema.parse(res.body)).toEqual({
      isAvailable: true,
      files: [
        { file: "src/balance.ts", status: "modified", added: 3, removed: 1, isUncommitted: true },
        { file: "README.md", status: "added", added: 1, removed: 0, isUncommitted: false },
      ],
    });
  });

  // sessions-live FR-217: « depuis ta review ».
  it("counts what changed since the reviewed commit, a re-squash included; a commit not recorded reads unavailable", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    const start = repo.commit("chore: start", { "src/balance.ts": "a\nb\nc\n" });
    const reviewed = repo.commit("feat: balance", { "src/balance.ts": "a\nB\nc\nd\n" });
    const fix = repo.commit("fix: balance", { "src/balance.ts": "a\nB\nc\nD\ne\n" });
    // The pass's landing squashes the branch again: one commit holding the whole work.
    execFileSync("git", ["reset", "-q", "--soft", start], { cwd: root });
    const squash = repo.commit("feat: balance", {});
    const current = buildRun({ commits: [{ sha: reviewed, subject: "feat: balance" }, { sha: fix, subject: "fix: balance" }, { sha: squash, subject: "feat: balance" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts"], current }));

    // Act
    const since = await request(ctx.app).get(`/v1/sessions/s1/files?since=${reviewed}`).expect(200);
    const unknown = await request(ctx.app).get("/v1/sessions/s1/files?since=abcdef0").expect(200);
    const invalid = await request(ctx.app).get("/v1/sessions/s1/files?since=HEAD~1");

    // Assert
    expect(fileSummarySchema.parse(since.body)).toEqual({ isAvailable: true, files: [{ file: "src/balance.ts", status: "modified", added: 2, removed: 1, isUncommitted: false }] });
    expect(fileSummarySchema.parse(unknown.body)).toEqual({ isAvailable: false, files: [] });
    expect(invalid.status).toBe(400);
  });

  it("marks a file git does not track yet as added and uncommitted, counted in full", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "README.md": "# Ledger\n" });
    repo.write("src/new.ts", "one\ntwo\n");
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/new.ts"] }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "src/new.ts", status: "added", added: 2, removed: 0, isUncommitted: true }]);
  });

  it("marks a file removed by the session as deleted", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "old.ts": "x\ny\n", "gone.ts": "z\n" });
    const sha = repo.commit("refactor: drop old", { "old.ts": null });
    repo.remove("gone.ts");
    const current = buildRun({ commits: [{ sha, subject: "refactor: drop old" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["old.ts", "gone.ts"], current }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([
      { file: "old.ts", status: "deleted", added: 0, removed: 2, isUncommitted: false },
      { file: "gone.ts", status: "deleted", added: 0, removed: 1, isUncommitted: true },
    ]);
  });

  it("gives no status and no lines to a file with no change found", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "src/balance.ts": "a\n" });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts"] }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "src/balance.ts", status: null, added: 0, removed: 0, isUncommitted: false }]);
  });

  it("gives no line counts to a binary file", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "README.md": "# Ledger\n" });
    const sha = repo.commit("feat: logo", { "logo.png": Buffer.from([0, 1, 2, 0, 255, 0]) });
    const current = buildRun({ commits: [{ sha, subject: "feat: logo" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["logo.png"], current }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "logo.png", status: "added", added: null, removed: null, isUncommitted: false }]);
  });

  it("gives no line counts to an untracked binary file", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "README.md": "# Ledger\n" });
    repo.write("logo.png", Buffer.from([0, 1, 2, 0, 255, 0]));
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["logo.png"] }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "logo.png", status: "added", added: null, removed: null, isUncommitted: true }]);
  });

  it("skips a commit git no longer has", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.commit("chore: start", { "src/balance.ts": "a\n" });
    repo.write("src/balance.ts", "b\n");
    const current = buildRun({ commits: [{ sha: "abcdef1", subject: "feat: landed then removed" }, { sha: "--output=pwned", subject: "odd" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts"], current }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "src/balance.ts", status: "modified", added: 1, removed: 1, isUncommitted: true }]);
  });

  it("reads a repository with no commit yet, every touched file untracked", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    const repo = createRepository(root);
    repo.write("a.ts", "x\n");
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["a.ts"] }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(fileSummarySchema.parse(res.body).files).toEqual([{ file: "a.ts", status: "added", added: 1, removed: 0, isUncommitted: true }]);
  });

  it("says the summary is unavailable when the session's folder is gone", async () => {
    // Arrange
    const root = join(ctx.code.dir, "removed-worktree");
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts"] }));

    // Act
    const res = await getFiles("s1");

    // Assert
    expect(res.status).toBe(200);
    expect(fileSummarySchema.parse(res.body)).toEqual({ isAvailable: false, files: [] });
  });

  it("returns 502 when git cannot run", async () => {
    // Arrange
    const root = ctx.code.folder("ledger");
    createRepository(root);
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["src/balance.ts"] }));
    const path = process.env.PATH;
    process.env.PATH = "";

    // Act
    let res: Awaited<ReturnType<typeof getFiles>>;
    try {
      res = await getFiles("s1");
    } finally {
      process.env.PATH = path;
    }

    // Assert
    expect(res.status).toBe(502);
    expect((res.body as ProblemDetails).code).toBe("git_failed");
  });

  it("returns 404 for a session the export does not hold", async () => {
    // Act
    const res = await getFiles("missing");

    // Assert
    expect(res.status).toBe(404);
  });

  // `session` BR-82: the files written, then those of the recorded commits.
  describe("the session's files", () => {
    const listedFiles = async (id = "s1") => {
      const res = await request(ctx.app).get("/v1/sessions");
      expect(res.status).toBe(200);
      return sessionsListSchema.parse(res.body).sessions.find((s) => s.id === id)?.touchedFiles;
    };
    const summaryFiles = async (id = "s1") => fileSummarySchema.parse((await getFiles(id)).body).files;
    const getDiff = (file: string) => request(ctx.app).get("/v1/sessions/s1/diff").query({ file });
    const withoutGit = async <T>(act: () => Promise<T>): Promise<T> => {
      const path = process.env.PATH;
      process.env.PATH = "";
      try {
        return await act();
      } finally {
        process.env.PATH = path;
      }
    };

    it("gives a session that only committed its commits' files, the same in the list, the summary and the diff", async () => {
      // Arrange
      const root = ctx.code.folder("ledger");
      const repo = createRepository(root);
      repo.commit("chore: start", { "README.md": "# Ledger\n" });
      const sha = repo.commit("feat: balance", { "src/balance.ts": "a\n", "src/été.ts": "b\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: [], current: buildRun({ commits: [{ sha, subject: "feat: balance" }] }) }));

      // Act
      const diff = await getDiff("src/été.ts");
      const other = await getDiff("README.md");
      const summary = await summaryFiles();
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["src/balance.ts", "src/été.ts"]);
      expect(summary).toEqual([
        { file: "src/balance.ts", status: "added", added: 1, removed: 0, isUncommitted: false },
        { file: "src/été.ts", status: "added", added: 1, removed: 0, isUncommitted: false },
      ]);
      expect(fileDiffSchema.parse(diff.body).commits[0]?.diff).toContain("+b");
      expect(other.status).toBe(404);
    });

    it("lists each file once, over the files written and every run's commits, a subagent's included", async () => {
      // Arrange
      const root = ctx.code.folder("ledger");
      const repo = createRepository(root);
      repo.commit("chore: start", { "old.ts": "x\ny\nz\n", "gone.ts": "g\n" });
      const first = repo.commit("feat: a", { "a.ts": "a\n", "b.ts": "b\n" });
      const second = repo.commit("refactor: move", { "old.ts": null, "new.ts": "x\ny\nz\n", "gone.ts": null, "b.ts": "B\n" });
      const earlier = buildRun({ id: "s1:0", agentId: "agent-1", since: "2025-12-31T08:00:00.000Z", commits: [{ sha: first, subject: "feat: a" }] });
      const current = buildRun({ commits: [{ sha: second, subject: "refactor: move" }] });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["b.ts", "draft.ts"], current, runs: [current, earlier] }));

      // Act
      const listed = await listedFiles();
      const summary = await summaryFiles();

      // Assert
      expect(listed).toEqual(["b.ts", "draft.ts", "a.ts", "gone.ts", "new.ts", "old.ts"]);
      expect(summary.map((f) => [f.file, f.status])).toEqual([
        ["b.ts", "added"], ["draft.ts", null], ["a.ts", "added"], ["gone.ts", "deleted"], ["new.ts", "added"], ["old.ts", "deleted"],
      ]);
    });

    it("takes from a merge commit only the files it resolved, never those the other branch brought", async () => {
      // Arrange
      const root = ctx.code.folder("ledger");
      const repo = createRepository(root);
      repo.commit("chore: start", { "a.ts": "a\n" });
      repo.git("checkout", "-q", "-b", "work");
      repo.commit("feat: work", { "a.ts": "work\n" });
      repo.git("checkout", "-q", "main");
      repo.commit("feat: other", { "a.ts": "main\n", "other.ts": "o\n" });
      repo.git("checkout", "-q", "work");
      expect(() => repo.git("merge", "-q", "main")).toThrow();
      const merge = repo.commit("chore: sync", { "a.ts": "both\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: [], current: buildRun({ commits: [{ sha: merge, subject: "chore: sync" }] }) }));

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["a.ts"]);
    });

    it("leaves out a commit's files outside the session's folder", async () => {
      // Arrange
      const repository = ctx.code.folder("ledger");
      const repo = createRepository(repository);
      const sha = repo.commit("feat: both", { "api/a.ts": "a\n", "web/b.ts": "b\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root: join(repository, "api"), touchedFiles: [], current: buildRun({ commits: [{ sha, subject: "feat: both" }] }) }));

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["a.ts"]);
    });

    it("keeps the other files when git no longer has a commit, or its sha is no sha", async () => {
      // Arrange
      const root = ctx.code.folder("ledger");
      const repo = createRepository(root);
      const sha = repo.commit("feat: a", { "a.ts": "a\n" });
      const current = buildRun({ commits: [{ sha: "abcdef1", subject: "feat: gone" }, { sha: "--output=pwned", subject: "odd" }, { sha, subject: "feat: a" }] });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["b.ts"], current }));

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["b.ts", "a.ts"]);
    });

    const removeFolder = (root: string) => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

    it("gives the files written alone once a folder that is no worktree is gone, a diff unavailable whatever the file", async () => {
      // Arrange
      const root = ctx.code.folder("ledger");
      const repo = createRepository(root);
      const sha = repo.commit("feat: a", { "a.ts": "a\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["b.ts"], current: buildRun({ commits: [{ sha, subject: "feat: a" }] }) }));
      const before = await listedFiles();
      removeFolder(root);

      // Act
      const after = await listedFiles();
      const diffs = [await getDiff("a.ts"), await getDiff("never-seen.ts")];

      // Assert
      expect(before).toEqual(["b.ts", "a.ts"]);
      expect(after).toEqual(["b.ts"]);
      expect(diffs.map((d) => [d.status, fileDiffSchema.parse(d.body).isAvailable])).toEqual([[200, false], [200, false]]);
    });

    // A worktree with one commit on both folders, removed as a landing does: its commit stays in the base checkout.
    const createWorktree = (name: string) => {
      const base = ctx.code.folder(name);
      const repo = createRepository(base);
      repo.commit("chore: start", { "README.md": "# Ledger\n" });
      const root = join(base, ".claude", "worktrees", "work");
      repo.git("worktree", "add", "-q", "-b", "work", root);
      mkdirSync(join(root, "api"));
      writeFileSync(join(root, "api", "a.ts"), "a\n");
      writeFileSync(join(root, "web.ts"), "w\n");
      const inWorktree = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
      inWorktree("add", "api/a.ts", "web.ts");
      inWorktree("commit", "-q", "-m", "feat: a");
      const sha = inWorktree("rev-parse", "--short", "HEAD");
      return { base, root, current: buildRun({ commits: [{ sha, subject: "feat: a" }, { sha: "abcdef1", subject: "feat: gone" }] }), remove: () => repo.git("worktree", "remove", "--force", root) };
    };

    it.each([["read before", true], ["never read before", false]])("keeps the commits' files of a worktree removed since, %s, its summary and diff unavailable", async (name, isReadBefore) => {
      // Arrange
      const { base, root, current, remove } = createWorktree(`ledger-${name.replaceAll(" ", "-")}`);
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, repo: `${base.replaceAll("\\", "/")}/.git`, touchedFiles: ["draft.ts"], current }));
      if (isReadBefore) await listedFiles();
      remove();

      // Act
      const listed = await listedFiles();
      const summary = await getFiles("s1");
      const diff = await getDiff("web.ts");

      // Assert
      expect(listed).toEqual(["draft.ts", "api/a.ts", "web.ts"]);
      expect(summary.body).toEqual({ isAvailable: false, files: [] });
      expect(fileDiffSchema.parse(diff.body).isAvailable).toBe(false);
    });

    it("keeps the paths relative to the session's folder when it was a subfolder of the removed worktree", async () => {
      // Arrange
      const { root, current, remove } = createWorktree("ledger-subfolder");
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root: join(root, "api"), repo: null, touchedFiles: [], current }));
      remove();

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["a.ts"]);
    });

    it("reads the base checkout when the removed worktree left its folder behind", async () => {
      // Arrange
      const { root, current, remove } = createWorktree("ledger-leftover");
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, repo: null, touchedFiles: [], current }));
      remove();
      mkdirSync(join(root, "api", "dist"), { recursive: true });

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["api/a.ts", "web.ts"]);
    });

    it("gives the files written alone once the worktree and its base checkout are gone", async () => {
      // Arrange
      const { base, root, current } = createWorktree("ledger-all-gone");
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, repo: null, touchedFiles: ["draft.ts"], current }));
      await listedFiles();
      removeFolder(base);

      // Act
      const listed = await listedFiles();

      // Assert
      expect(listed).toEqual(["draft.ts"]);
    });

    it("keeps the commits read before one git cannot read, and says so when the person asks for the files", async () => {
      // Arrange
      const root = ctx.code.folder("ledger-broken");
      const repo = createRepository(root);
      const sha = repo.commit("feat: a", { "a.ts": "a\n" });
      const broken = repo.commit("feat: b", { "b.ts": "b\n" });
      const tree = repo.git("rev-parse", `${broken}^{tree}`);
      rmSync(join(root, ".git", "objects", tree.slice(0, 2), tree.slice(2)), { force: true });
      // 50 commits fill the first batch, the broken one falls in the second.
      const unknown = Array.from({ length: 49 }, (_, i) => ({ sha: `abcdef${String(i).padStart(4, "0")}`, subject: "feat: gone" }));
      const current = buildRun({ commits: [{ sha, subject: "feat: a" }, ...unknown, { sha: broken, subject: "feat: b" }] });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["draft.ts"], current }));

      // Act
      const listed = await listedFiles();
      const summary = await getFiles("s1");
      const diff = await getDiff("b.ts");

      // Assert
      expect(listed).toEqual(["draft.ts", "a.ts"]);
      expect([summary.status, diff.status]).toEqual([502, 502]);
      expect((summary.body as ProblemDetails).code).toBe("git_failed");
    });

    it("reads every commit past one log's 50, asked by several requests at once", async () => {
      // Arrange
      const root = ctx.code.folder("ledger-many");
      const repo = createRepository(root);
      const commits = Array.from({ length: 53 }, (_, i) => ({ sha: repo.commit(`feat: ${String(i)}`, { [`f${String(i)}.ts`]: "x\n" }), subject: `feat: ${String(i)}` }));
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: [], current: buildRun({ commits }) }));

      // Act
      const [listed, summary, again] = await Promise.all([listedFiles(), summaryFiles(), listedFiles()]);

      // Assert
      const expected = commits.map((_, i) => `f${String(i)}.ts`);
      expect(listed).toEqual(expected);
      expect(again).toEqual(expected);
      expect(summary.map((f) => f.file)).toEqual(expected);
    }, 30_000);

    it("gives the files written alone while git fails, and tries again after 30 s", async () => {
      // Arrange
      const root = ctx.code.folder("ledger-retry");
      const repo = createRepository(root);
      const sha = repo.commit("feat: a", { "a.ts": "a\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: ["b.ts"], current: buildRun({ commits: [{ sha, subject: "feat: a" }] }) }));

      // Act
      const failing = await withoutGit(() => listedFiles());
      const soon = await listedFiles();
      ctx.clock.set("2026-01-01T00:00:31.000Z");
      const later = await listedFiles();

      // Assert
      expect(failing).toEqual(["b.ts"]);
      expect(soon).toEqual(["b.ts"]);
      expect(later).toEqual(["b.ts", "a.ts"]);
    });

    it("reads again by halves the commits whose paths pass git's 1 MB of output, none left out", async () => {
      // Arrange: 4000 paths of about 170 characters a commit, written in the index alone.
      const root = ctx.code.folder("ledger-cut");
      const repo = createRepository(root);
      writeFileSync(join(root, "x"), "x\n");
      const blob = repo.git("hash-object", "-w", "x");
      const commitMany = (folder: string) => {
        const input = Array.from({ length: 4000 }, (_, i) => `100644 ${blob}\t${folder}/${"p".repeat(160)}${String(i)}.ts\n`).join("");
        execFileSync("git", ["update-index", "--index-info"], { cwd: root, input });
        repo.git("commit", "-q", "-m", folder);
        return repo.git("rev-parse", "--short", "HEAD");
      };
      const shas = [commitMany("a"), commitMany("b")];

      // Act
      const paths = await createGitDiffReader().commitPaths(root, shas);

      // Assert
      expect(shas.map((sha) => paths.get(sha)?.length)).toEqual([4000, 4000]);
    }, 30_000);

    it("reads the files at once for the person, whatever the refresh's last failure", async () => {
      // Arrange
      const root = ctx.code.folder("ledger-asked");
      const repo = createRepository(root);
      const sha = repo.commit("feat: a", { "a.ts": "a\n" });
      ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: [], current: buildRun({ commits: [{ sha, subject: "feat: a" }] }) }));
      await withoutGit(() => listedFiles());

      // Act
      const diff = await getDiff("a.ts");
      const summary = await summaryFiles();

      // Assert
      expect(diff.status).toBe(200);
      expect(summary.map((f) => f.file)).toEqual(["a.ts"]);
    });

    it("reads a commit's files once: the next refresh runs no git, a new commit is read", async () => {
      // Arrange
      const root = ctx.code.folder("ledger-once");
      const repo = createRepository(root);
      const first = { sha: repo.commit("feat: a", { "a.ts": "a\n" }), subject: "feat: a" };
      const gone = { sha: "abcdef1", subject: "feat: gone" };
      const seed = (commits: { sha: string; subject: string }[]) => ctx.seed.session(buildSessionFile({ sessionId: "s1", root, touchedFiles: [], current: buildRun({ commits }) }));
      seed([first, gone]);
      await listedFiles();

      // Act
      const again = await withoutGit(() => listedFiles());
      seed([first, gone, { sha: repo.commit("feat: b", { "b.ts": "b\n" }), subject: "feat: b" }]);
      const next = await listedFiles();

      // Assert
      expect(again).toEqual(["a.ts"]);
      expect(next).toEqual(["a.ts", "b.ts"]);
    });
  });
});
