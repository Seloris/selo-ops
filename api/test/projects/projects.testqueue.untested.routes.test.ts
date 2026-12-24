import { existsSync } from "node:fs";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { useTestQueue, choose, ctx, entryOf, git, head, hideNotice, landing, lands, notices, pathOf, post, problemOf, root, row, setCli, setProject, take, tick, underTest, validated, work } from "./projects.testqueue.fixture.js";

// `project` BR-60: the branches that skip their test, a guided review launched on one, and what a restart reads.

describe("a branch under test in the main checkout", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("the branches that skip their test", () => {
    it("merges after the branch under test, before the next test is offered", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await work("search");
      await take("tags");

      // Act
      const queued = await post("export", "merge-untested").expect(200);

      // Assert
      expect(queued.body).toEqual({ landing: "queued" });
      expect((await entryOf("export"))?.test).toMatchObject({ isTested: false, isAwaiting: false, isMergeAsked: true });
      await tick();
      expect(ctx.launches).toEqual([]);

      await validated("tags");
      await tick();
      expect(ctx.launches).toHaveLength(1);
      await lands("tags");
      expect(problemOf(await post("search", "test").expect(409))).toMatchObject({ code: "merge_pending", detail: "wt-export" });
      await tick();
      expect(ctx.launches.at(-1)?.command).toContain("Land the worktree export");
      expect((await entryOf("export"))?.test?.isMergeAsked).toBe(false);
      await lands("export");
      await tick();
      expect((await take("search")).state).toBe("testing");
    });

    it("merges at once while nothing holds the checkout, the choice kept on the branch when no session is known", async () => {
      // Arrange
      await work("tags", undefined, { isKnown: false });
      await work("export", undefined, { isKnown: false });
      await choose("export", false);
      expect((await entryOf("export"))?.test?.isTested).toBe(false);
      await choose("export", true);

      // Act
      const res = await post("tags", "merge-untested").expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "started" });
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree tags")]);
      expect((await entryOf("export"))?.test).toMatchObject({ isTested: true, isAwaiting: true });
    });

    it("moves nothing when the merge cannot start, and forgets a yes once the branch is to be tested", async () => {
      // Arrange
      await work("tags");
      await setCli(false);

      // Act, Assert
      expect(problemOf(await post("tags", "merge-untested").expect(409)).code).toBe("cli_launch_off");
      expect((await entryOf("tags"))?.test?.isTested).toBe(true);

      await setCli(true);
      await work("export");
      await take("export");
      await post("tags", "merge-untested").expect(200);
      await request(ctx.app).put("/v1/sessions/s-tags/test-choice").send({ isTested: true }).expect(200);
      await tick();
      await choose("tags", false);
      expect((await entryOf("tags"))?.test).toMatchObject({ isTested: false, isMergeAsked: false });
    });

    it("moves nothing in a folder Claude Code does not trust, « Masquer » hiding that branch's merge alone", async () => {
      // Arrange
      await work("tags");
      await work("export");
      ctx.trust.write({ projects: {} });

      // Act
      const problem = problemOf(await post("tags", "merge-untested").expect(409));
      await hideNotice(problem);
      await post("tags", "merge-untested").expect(409);
      const retried = await notices();
      await post("export", "merge-untested").expect(409);

      // Assert
      expect(problem).toMatchObject({ code: "folder_not_trusted", untrusted: { root } });
      expect((await entryOf("tags"))?.test).toMatchObject({ isTested: true, isMergeAsked: false });
      expect(ctx.launches).toEqual([]);
      expect(retried).toEqual([]);
      expect(await notices()).toHaveLength(1);
    });

    it("lets a branch be tested while the automatic merge of another cannot start in a folder not trusted", async () => {
      // Arrange
      setProject({ SELO_TEST_QUEUE: "on", SELO_MERGE: "auto" });
      await work("tags");
      await work("export");
      await choose("tags", false);
      const held = problemOf(await post("export", "test").expect(409));
      ctx.trust.write({ projects: {} });

      // Act
      const taken = await take("export");

      // Assert
      expect(held).toMatchObject({ code: "merge_pending", detail: "wt-tags" });
      expect(taken.state).toBe("testing");
      expect(head()).toBe("wt-export");
    });

    it("keeps the yes given by validating a review during a test", async () => {
      // Arrange
      await work("tags");
      await work("export", undefined, { review: { kind: "functional", reason: null, points: [] } });
      await choose("export", false);
      await take("tags");
      const list = sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
      const { runId } = list.sessions.find((s) => s.id === "s-export")!;

      // Act
      const res = await request(ctx.app).post("/v1/sessions/s-export/review/validate").send({ runId }).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "queued", refusal: null });
      expect(await entryOf("export")).toMatchObject({ isHeld: false, test: { isMergeAsked: true } });
    });

    it("lets them merge while another branch's merge failed, that one left to the person", async () => {
      // Arrange
      setProject({ SELO_TEST_QUEUE: "on", SELO_MERGE: "auto" });
      await work("tags");
      await work("export");
      await choose("export", false);
      await row("wt-tags", { state: "merge-failed" });

      // Act
      await ctx.app.autoLanding().tick();

      // Assert
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree export")]);
    });
  });

  // `project` BR-55 beside BR-56 to BR-60: the review reads and corrects the branch in its own worktree.
  describe("a guided review launched on its work", () => {
    const guided = (name: string) => request(ctx.app).put(`/v1/sessions/s-${name}/launched-review`);
    const launchGuided = async (name: string) => guided(name).send({ runId: (await sessionOf(name)).runId });
    const sessionOf = async (name: string) => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.id === `s-${name}`)!;
    const free = () => ctx.testQueue.tick();
    const known = async (name: string) => {
      const sha = git(pathOf(name), "rev-parse", "--short", "HEAD");
      const current = buildRun({ phase: "job-done", commits: [{ sha, subject: `feat(home): ${name}` }] });
      ctx.seed.session(buildSessionFile({ sessionId: `s-${name}`, root: pathOf(name), repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current, runs: [current], touchedFiles: [`${name}.ts`] }));
    };

    it("has its freed worktree made again, kept until the review ends, its branch neither tested nor merged meanwhile", async () => {
      // Arrange
      await work("tags", { "tags.ts": "1\n" });
      await known("tags");
      await free();
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect((await sessionOf("tags")).guidedLaunch).toEqual({ block: null });

      // Act
      expect((await launchGuided("tags")).status).toBe(202);
      await free();

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await entryOf("tags")).toMatchObject({ isInGuidedReview: true, test: { isAwaiting: true } });
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("landing_guided_review");
      expect(problemOf(await post("tags", "merge-untested").expect(409)).code).toBe("landing_guided_review");
      expect(head()).toBe("main");
      expect(ctx.launches).toEqual([]);

      // Act
      await request(ctx.app).delete("/v1/sessions/s-tags/launched-review").expect(204);
      ctx.clock.set("2026-11-23T10:02:00.000Z");
      await free();

      // Assert
      expect(existsSync(pathOf("tags"))).toBe(false);
      await take("tags");
    });

    it("is refused while its branch is under test, the checkout and its state untouched", async () => {
      // Arrange
      await work("tags", { "tags.ts": "1\n" });
      await known("tags");
      await take("tags");

      // Act, Assert
      expect((await sessionOf("tags")).guidedLaunch).toEqual({ block: "testing" });
      expect(problemOf((await launchGuided("tags")))).toMatchObject({ code: "guided_launch_blocked", detail: "testing" });
      expect(await underTest()).toMatchObject({ branch: "wt-tags", state: "testing" });
      expect((await entryOf("tags"))?.isInGuidedReview).toBe(false);
    });
  });

  // Only the database outlives Selo Ops: the first tick reads each state against the checkout.
  describe("after a restart", () => {
    it.each([
      ["updating", "main", null],
      ["updating", "wt-tags", "testing"],
      ["testing", "main", null],
      ["testing", "wt-tags", "testing"],
      ["merging", "wt-tags", "testing"],
      ["merging", "main", "merge-failed"],
      ["merge-failed", "main", "merge-failed"],
    ] as const)("reads %s with the checkout on %s as %s", async (state, branch, expected) => {
      // Arrange
      await work("tags");
      if (branch !== "main") landing("test", "tags");
      await row("wt-tags", { state });
      ctx.clock.set("2026-11-23T12:00:00.000Z");

      // Act
      await tick();

      // Assert
      expect((await underTest())?.state ?? null).toBe(expected);
      expect(head()).toBe(branch);
    });
  });
});
