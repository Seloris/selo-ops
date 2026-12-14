import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLandingRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionsListSchema, type SessionRow } from "../../src/features/sessions/sessions.schema.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-89, BR-90, `ticket` BR-07: a work's track and branches in the sessions list, and its ticket « Livré » once
// landed on a target other than the base.

const WORK = "4a5b6c7d-8e9f-4a0b-9c1d-2e3f4a5b6c7d";
const LANDING = "5b6c7d8e-9f0a-4b1c-8d2e-3f4a5b6c7d8e";
const WORKTREE = "fix-menu";
const BRANCH = "fix/menu";
const TARGET = "feat/user/daniel";
const SHA = "a1b2c3d";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("a work's track and branches", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("kookiz", "develop"));
    ctx.seed.project(buildProjectFile({ root, branch: "develop", baseBranch: "develop" }));
    write("selo.yaml", "selo: 3.10.0\nname: kookiz\nbase_branch: develop\n");
    ctx.clock.set("2026-12-14T12:00:00.000Z");
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const pathOf = () => `${root}/.claude/worktrees/${WORKTREE}`;
  // The worktree as git records it, with its project file, its branch and its work's session.
  const worktree = (run: Parameters<typeof buildRun>[0] = {}) => {
    write(`.git/worktrees/${WORKTREE}/gitdir`, `${pathOf()}/.git\n`);
    mkdirSync(pathOf(), { recursive: true });
    ctx.seed.project(buildProjectFile({ root: pathOf(), repo: `${root}/.git`, branch: BRANCH, baseBranch: "develop" }));
    const current = buildRun({ flow: "pilot", skill: "build", phase: "job-done", commits: [{ sha: SHA, subject: "fix(menu): allergens" }], ...run });
    ctx.seed.session(buildSessionFile({ sessionId: WORK, root: pathOf(), repo: `${root}/.git`, status: "ended", current, runs: [current] }));
  };
  const target = () => write(".git/config", `[core]\n\tbare = false\n[branch "${BRANCH}"]\n\tseloTarget = ${TARGET}\n`);
  const entry = () => write(`.git/selo/landings/${WORKTREE}.json`, JSON.stringify({ worktree: WORKTREE, path: pathOf(), branch: BRANCH, baseBranch: TARGET, sha: SHA, subject: "fix(menu): allergens", readyAt: "2026-12-14T11:00:00.000Z", status: "ready", review: { kind: "none", reason: "rien de risqué", points: [] } }));
  // A landing session of the worktree, ended, its entry gone: the work merged into the branch its launch recorded.
  const landed = async (baseBranch: string | null) => {
    ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, status: "ended", writtenAt: "2026-12-14T11:30:00.000Z", current: buildRun({ phase: "job-done" }) }));
    await createSessionLandingRepository(ctx.db).save({ sessionId: LANDING, worktree: WORKTREE, worktreePath: pathOf(), sha: SHA, landedSessionId: WORK, developingSessionId: WORK, changelog: null, subject: "fix(menu): allergens", baseBranch, linkedAt: new Date("2026-12-14T11:10:00.000Z") });
  };
  const one = async (id = WORK): Promise<SessionRow | undefined> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === id);

  it("reads « travail → base » when the work's branch records no target", async () => {
    // Arrange
    worktree();

    // Act
    const work = await one();

    // Assert
    expect(work?.branches).toEqual({ work: BRANCH, target: "develop", base: "develop" });
    expect(work?.track).toEqual({ reached: "built", merged: null });
  });

  it("reads the target selo recorded on the work's branch, and a session of the checkout as on its branch", async () => {
    // Arrange
    worktree();
    target();
    ctx.seed.session(buildSessionFile({ sessionId: "checkout", root, current: buildRun({ flow: "fastlane", skill: "fastlane", phase: "working" }) }));

    // Act
    const work = await one();
    const checkout = await one("checkout");

    // Assert
    expect(work?.branches).toEqual({ work: BRANCH, target: TARGET, base: "develop" });
    expect(checkout?.branches).toEqual({ work: null, target: "develop", base: "develop" });
  });

  it("reads « Sans review » done from its entry, then « Mergé dans » its target once landed, its target kept after its branch is gone", async () => {
    // Arrange
    worktree({ review: { kind: "none", reason: "rien de risqué" } });
    entry();
    const before = await one();
    await landed(TARGET);
    rmSync(join(root, ".git", "selo", "landings", `${WORKTREE}.json`));

    // Act
    const after = await one();

    // Assert
    expect(before?.track?.reached).toBe("review");
    expect(before?.branches?.target).toBe(TARGET);
    expect(after?.track).toEqual({ reached: "merged", merged: { branch: TARGET, sha: SHA, at: null } });
    expect(after?.branches).toEqual({ work: BRANCH, target: TARGET, base: "develop" });
  });

  it("drops the work's branch once its worktree is removed, whatever its project file says", async () => {
    // Arrange
    worktree();
    target();
    rmSync(pathOf(), { recursive: true });

    // Act
    const work = await one();

    // Assert
    expect(work?.branches).toEqual({ work: null, target: TARGET, base: "develop" });
  });

  it("reads a landing recorded before its branch was kept as merged into the base", async () => {
    // Arrange
    worktree();
    await landed(null);

    // Act, Assert
    expect((await one())?.track?.merged?.branch).toBe("develop");
  });

  describe("its ticket", () => {
    const ticket = { id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Allergènes du menu", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
      createdAt: "2026-12-14T09:00:00.000Z", handedAt: "2026-12-14T09:00:00.000Z", sessionId: WORK, landed: null, researchSessionId: null,
      history: [{ at: "2026-12-14T09:00:00.000Z", kind: "launched", from: "new", to: "in_progress" }] };
    const tickets = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/tickets`).expect(200)).body).tickets;

    it("is « Livré » once its work landed on its target, that branch kept with its commit", async () => {
      // Arrange
      worktree();
      await landed(TARGET);
      write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [ticket] }));

      // Act
      const [delivered] = await tickets();

      // Assert
      expect(delivered).toMatchObject({ status: "done", landed: { sha: SHA, branch: TARGET } });
    });

    it("is not « Livré » while its landing runs, its entry still there", async () => {
      // Arrange
      worktree();
      entry();
      await landed(TARGET);
      write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [ticket] }));

      // Act
      const [waiting] = await tickets();

      // Assert
      expect(waiting).toMatchObject({ landed: null });
      expect(waiting?.status).not.toBe("done");
    });

    it("is not « Livré » from a landing on the base, which the changelog gives", async () => {
      // Arrange
      worktree();
      await landed("develop");
      write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [ticket] }));

      // Act
      const [waiting] = await tickets();

      // Assert
      expect(waiting).toMatchObject({ landed: null });
    });

    it("is never set « En review » by hand", async () => {
      // Arrange
      write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [ticket] }));

      // Act
      const res = await request(ctx.app).patch(`/v1/projects/${rootKeyOf(root)}/tickets/1`).send({ status: "in_review" });

      // Assert
      expect(res.status).toBe(400);
    });
  });
});
