import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionsResponseSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

describe("session commits after a rebase", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  // A real repository in a folder named as a worktree's: main, then a branch of two commits rebased on a newer main.
  function rebasedBranch(folder = ".claude/worktrees/feature") {
    const root = ctx.code.folder(folder);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
    git("init", "-q", "-b", "main");
    for (const [k, v] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"]] as const) git("config", k, v);
    const commit = (file: string, subject: string) => {
      writeFileSync(join(root, file), subject);
      git("add", file);
      git("commit", "-q", "-m", subject);
      return git("rev-parse", "--short", "HEAD");
    };
    commit("base.txt", "chore: base");
    git("checkout", "-q", "-b", "feature");
    const first = commit("a.txt", "feat: first");
    const second = commit("b.txt", "feat: second");
    git("checkout", "-q", "main");
    commit("main.txt", "chore: main moved");
    git("checkout", "-q", "feature");
    git("rebase", "-q", "main");
    return { root, first, second, rebasedFirst: git("rev-parse", "--short", "HEAD~1"), rebasedSecond: git("rev-parse", "--short", "HEAD") };
  }

  const list = async () => sessionsResponseSchema.parse((await request(ctx.app).get("/v1/sessions")).body);

  it("replaces the recorded shas a rebase rewrote with the branch's commits of the same subject", async () => {
    // Arrange
    const repo = rebasedBranch();
    expect(repo.rebasedFirst).not.toBe(repo.first);
    const current = buildRun({ commits: [{ sha: repo.first, subject: "feat: first" }, { sha: repo.second, subject: "feat: second" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root: repo.root, current }));

    // Act
    const { sessions } = await list();

    // Assert
    expect(sessions.find((s) => s.id === "s1")?.commits).toEqual([
      { sha: repo.rebasedFirst, subject: "feat: first" },
      { sha: repo.rebasedSecond, subject: "feat: second" },
    ]);
  });

  it("keeps a recorded sha that is still on the branch, and one with no commit of its subject there", async () => {
    // Arrange
    const repo = rebasedBranch();
    const current = buildRun({ commits: [{ sha: repo.rebasedFirst, subject: "feat: first" }, { sha: "abcdef1", subject: "feat: landed elsewhere" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root: repo.root, current }));

    // Act
    const { sessions } = await list();

    // Assert
    expect(sessions.find((s) => s.id === "s1")?.commits.map((c) => c.sha)).toEqual([repo.rebasedFirst, "abcdef1"]);
  });

  it("keeps the recorded shas of a folder that is no worktree's", async () => {
    // Arrange
    const repo = rebasedBranch("plain-checkout");
    const current = buildRun({ commits: [{ sha: repo.first, subject: "feat: first" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root: repo.root, current }));

    // Act
    const { sessions } = await list();

    // Assert
    expect(sessions.find((s) => s.id === "s1")?.commits.map((c) => c.sha)).toEqual([repo.first]);
  });

  it("keeps the recorded shas when git cannot read the folder, and never sends a non-hex sha to it", async () => {
    // Arrange
    const root = ctx.code.folder(".claude/worktrees/no-repository");
    const current = buildRun({ commits: [{ sha: "abcdef1", subject: "feat: first" }, { sha: "--output=x", subject: "feat: second" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root, current }));

    // Act
    const { sessions } = await list();

    // Assert
    expect(sessions.find((s) => s.id === "s1")?.commits.map((c) => c.sha)).toEqual(["abcdef1", "--output=x"]);
  });

  it("gives a branch commit to one recorded commit of its subject only, the newest", async () => {
    // Arrange
    const repo = rebasedBranch();
    const current = buildRun({ commits: [{ sha: "abcdef1", subject: "feat: first" }, { sha: "abcdef2", subject: "feat: first" }] });
    ctx.seed.session(buildSessionFile({ sessionId: "s1", root: repo.root, current }));

    // Act
    const { sessions } = await list();

    // Assert
    expect(sessions.find((s) => s.id === "s1")?.commits.map((c) => c.sha)).toEqual(["abcdef1", repo.rebasedFirst]);
  });
});
