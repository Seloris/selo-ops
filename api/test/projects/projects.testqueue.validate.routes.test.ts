import { describe, expect, it } from "vitest";
import { projectTestBranches } from "../../src/features/projects/projects.table.js";
import { useTestQueue, ctx, entryOf, git, head, hideNotice, landing, lands, notices, onBase, post, problemOf, root, session, setCli, setProject, take, tick, underTest, validated, work, write } from "./projects.testqueue.fixture.js";

// `project` BR-59: « Validé » and its merge.

describe("a branch under test in the main checkout", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("« Validé »", () => {
    it.each([["Je le lance", {}], ["Seul quand rien n'attend", { SELO_MERGE: "auto" }]])("puts the checkout back and starts the merge under « %s », the branch gone once merged", async (_name, env) => {
      // Arrange
      setProject({ SELO_TEST_QUEUE: "on", ...env });
      await work("tags");
      await take("tags");

      // Act
      const taken = await validated("tags");

      // Assert
      expect(taken).toMatchObject({ state: "merging", sessionId: "l-1", failure: null });
      expect(head()).toBe("main");
      expect(ctx.launches.map((l) => l.command)).toEqual([expect.stringContaining("Land the worktree tags")]);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("merge_started");

      await tick();
      expect((await underTest())?.state).toBe("merging");
      await lands("tags");
      await tick();
      expect(await underTest()).toBeNull();
      expect(await ctx.db.select().from(projectTestBranches)).toEqual([]);
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
    });

    it("registers again a branch that moved since its entry, its work still one commit", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      onBase("tags.txt", "fixed\n");

      // Act
      await validated("tags");

      // Assert
      expect(git(root, "rev-list", "--count", "main..wt-tags")).toBe("1");
      expect(git(root, "show", "wt-tags:tags.txt")).toBe("fixed");
      expect(git(root, "rev-parse", "wt-tags").startsWith((await entryOf("tags"))!.sha)).toBe(true);
    });

    it("names each change not committed, the branch still under test", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "validate").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("wt-tags");
      expect(await underTest()).toMatchObject({ state: "testing", since: "2026-11-23T10:00:00.000Z" });
      expect(ctx.launches).toEqual([]);
    });

    it("moves nothing when no session can start, an agent works in the checkout, or the branch is not under test", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await take("tags");

      // Act, Assert
      expect(problemOf(await post("export", "validate").expect(409)).code).toBe("branch_not_under_test");
      await setCli(false);
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("cli_launch_off");
      await setCli(true);
      await session("s-free", root, "working");
      expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("checkout_session_working");
      expect(head()).toBe("wt-tags");
      expect((await underTest())?.state).toBe("testing");
    });

    it("moves nothing in a folder Claude Code does not trust, « Masquer » hiding this « Validé » alone", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await take("tags");
      ctx.trust.write({ projects: {} });

      // Act
      const problem = problemOf(await post("tags", "validate").expect(409));
      await hideNotice(problem);
      await post("tags", "validate").expect(409);
      const retried = await notices();
      const [checkout, state] = [head(), (await underTest())?.state];
      // Another action there: the checkout free again, « Merger sans test » on the other branch.
      await post("tags", "abandon").expect(204);
      await post("export", "merge-untested").expect(409);

      // Assert
      expect(problem).toMatchObject({ code: "folder_not_trusted", untrusted: { root } });
      expect([checkout, state]).toEqual(["wt-tags", "testing"]);
      expect(ctx.launches).toEqual([]);
      expect(retried).toEqual([]);
      expect(await notices()).toEqual([{ id: problem.untrusted?.id, root }]);
    });

    it("reads « Merge échoué » when the launch fails, started again by a second click", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));

      // Act
      const failed = await validated("tags");
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-l9", sessionId: "l-9" }));
      const again = await validated("tags");

      // Assert
      expect(failed).toMatchObject({ state: "merge-failed", failure: { code: "launch_failed", message: "boom" } });
      expect(again).toMatchObject({ state: "merging", sessionId: "l-9", failure: null });
      expect(head()).toBe("main");
    });

    it("keeps a branch whose merge ended without landing, no other test before it is merged or tested again", async () => {
      // Arrange
      await work("tags");
      await work("export");
      await take("tags");
      await validated("tags");
      landing("fail", "tags", "tests red");
      await session("l-1", root, "job-done");

      // Act
      await tick();

      // Assert
      expect(await underTest()).toMatchObject({ branch: "wt-tags", state: "merge-failed", failure: { code: "landing_failed", message: "tests red" } });
      expect(problemOf(await post("export", "test").expect(409)).code).toBe("branch_under_test");

      // « Relancer le merge », of the same commit.
      expect(await validated("tags")).toMatchObject({ state: "merging", sessionId: "l-2", failure: null });
      await session("l-2", root, "stopped");
      await tick();
      expect(await underTest()).toMatchObject({ state: "merge-failed", failure: { code: "landing_failed", message: "tests red" } });

      // « Remettre en test ».
      expect(await take("tags")).toMatchObject({ state: "testing", passes: 2, failure: null });
      expect(head()).toBe("wt-tags");
      expect((await entryOf("tags"))?.status).toBe("ready");
    });
  });
});
