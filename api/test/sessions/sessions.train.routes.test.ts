import { execFileSync } from "node:child_process";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLandingRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionSchema, sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-56: a release train is credited with each squash commit it landed and its release commit, read from the
// base branch of a real repository, though the export recorded only some of them.

const slash = (path: string) => path.replace(/\\/g, "/");
const LINKED = Date.UTC(2026, 0, 2, 10, 0, 0, 500);
const at = (seconds: number) => new Date(LINKED - 500 + seconds * 1000).toISOString();
const WORKS = ["pinned", "cleanup", "recette", "due-date", "servers"];
const SUBJECTS = WORKS.map((w) => `feat(${w}): ${w} work`);
const subjectAt = (i: number) => SUBJECTS[i] ?? "";

function createRepository(root: string) {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main");
  for (const [key, value] of [["user.email", "test@example.com"], ["user.name", "Test"], ["commit.gpgsign", "false"]] as [string, string][]) git("config", key, value);
  // An empty commit at the given second from the link, its short sha as the API gives it.
  return (subject: string, seconds: number) => {
    execFileSync("git", ["commit", "-q", "--allow-empty", "-m", subject], { cwd: root, env: { ...process.env, GIT_COMMITTER_DATE: at(seconds) } });
    return git("rev-parse", "--short=8", "HEAD");
  };
}

describe("a release train's commits", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  // The train 038da8c8's case: five squash commits and a release on main, the export holding the third and the release.
  const seedTrain = async (baseBranch: string) => {
    const root = slash(ctx.code.folder("selo"));
    const commit = createRepository(root);
    commit(subjectAt(0), -3600);
    const landed = [commit(subjectAt(0), 10), commit(subjectAt(1), 20)];
    commit("fix(other): another session's work", 25);
    landed.push(commit(subjectAt(2), 30), commit(subjectAt(3), 40), commit(subjectAt(4), 50));
    const release = commit("chore(release): 0.3", 60);
    // A later train, after the session's last write.
    commit(subjectAt(4), 200);
    commit("chore(release): 0.4", 210);
    ctx.seed.project(buildProjectFile({ root, baseBranch }));
    ctx.seed.session(buildSessionFile({
      sessionId: "train", root, status: "ended", writtenAt: at(120),
      current: buildRun({ phase: "job-done", commits: [{ sha: landed[2] ?? "", subject: subjectAt(2) }, { sha: release, subject: "chore(release): 0.3" }] }),
    }));
    const landings = createSessionLandingRepository(ctx.db);
    for (const [i, w] of WORKS.entries()) {
      await landings.save({ sessionId: "train", worktree: w, worktreePath: `${root}/.claude/worktrees/${w}`, sha: `abc000${i}`, landedSessionId: null, developingSessionId: null, changelog: null, subject: subjectAt(i), linkedAt: new Date(LINKED + i) });
    }
    return { landed, release };
  };

  it("credits the train with its five squash commits and its release, not another session's commit, an older one of the same subject nor a later train's", async () => {
    // Arrange
    const { landed, release } = await seedTrain("main");

    // Act
    const res = await request(ctx.app).get("/v1/sessions/train");
    const list = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);

    // Assert
    expect(res.status).toBe(200);
    const session = sessionSchema.parse(res.body);
    const commits = [...landed.map((sha, i) => ({ sha, subject: subjectAt(i) })), { sha: release, subject: "chore(release): 0.3" }];
    expect(session.commits).toEqual(commits);
    expect(session.landingWorks.map((w) => [w.worktree, w.step, w.commit?.sha])).toEqual(WORKS.map((w, i) => [w, "merged", landed[i]]));
    expect(session.landingRelease).toMatchObject({ sha: release, version: "0.3" });
    expect(list.sessions.find((s) => s.id === "train")?.commits).toEqual(commits);
  });

  it("keeps the commits the export recorded when git cannot read the base branch", async () => {
    // Arrange
    const { landed, release } = await seedTrain("nope");

    // Act
    const res = await request(ctx.app).get("/v1/sessions/train");

    // Assert
    expect(res.status).toBe(200);
    expect(sessionSchema.parse(res.body).commits).toEqual([{ sha: landed[2], subject: subjectAt(2) }, { sha: release, subject: "chore(release): 0.3" }]);
  });
});
