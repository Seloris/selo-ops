import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { projectTestBranches } from "../../src/features/projects/projects.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { useTestQueue, ctx, git, head, id, landings, onBase, pathOf, post, problemOf, root, session, take, ticket, ticketNow, underTest, validated, work, write } from "./projects.testqueue.fixture.js";

// `project` BR-62: « Abandonner ».

describe("a problem found during a test, or its branch abandoned", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("« Abandonner »", () => {
    it("puts the checkout back on the base, the branch kept with its worktree, its ticket stalled in « Construction »", async () => {
      // Arrange
      await work("tags");
      ticket("tags");
      await ticketNow();
      await take("tags");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(head()).toBe("main");
      expect(git(pathOf("tags"), "branch", "--show-current")).toBe("wt-tags");
      expect(await landings()).toMatchObject({ entries: [], testQueue: { checkoutBranch: "main", underTest: null, abandoned: [] } });
      expect(await ctx.db.select().from(projectTestBranches)).toEqual([]);
      const abandoned = await ticketNow();
      expect(abandoned).toMatchObject({ status: "building", stall: "test_abandoned", sessionId: "s-tags" });
      expect(abandoned.history.at(-1)).toMatchObject({ kind: "status", from: "review", to: "building", reason: "abandoned", worktree: "tags" });
    });

    it("never reads as waiting for its test while it leaves", async () => {
      // Arrange
      await work("tags");
      await take("tags");

      // Act
      let isDone = false;
      const abandon = post("tags", "abandon").expect(204).then(() => void (isDone = true));
      const reads: string[] = [];
      while (!isDone) {
        const { entries, testQueue } = await landings();
        reads.push(entries.some((e) => e.test?.isAwaiting === true && e.test.underTest === null) ? `waiting, ${String(testQueue?.checkoutBranch)}` : "ok");
      }
      await abandon;

      // Assert
      expect(reads.length).toBeGreaterThan(3);
      expect(new Set(reads)).toEqual(new Set(["ok"]));
    });

    it("stays under test when its worktree cannot be made again, a second « Abandonner » finishing", async () => {
      // Arrange
      await work("tags", { "drizzle/0002_tags.sql": "select 1;\n" });
      ticket("tags");
      await take("tags");
      const folder = join(root, ".claude/worktrees");
      rmSync(folder, { recursive: true });
      writeFileSync(folder, "");

      // Act
      const problem = problemOf(await post("tags", "abandon").expect(409));

      // Assert
      expect(problem.code).toBe("worktree_not_restored");
      expect(head()).toBe("wt-tags");
      expect((await landings()).testQueue).toMatchObject({ underTest: { branch: "wt-tags", state: "testing", passes: 1 }, abandoned: [] });
      expect((await ticketNow()).status).toBe("review");

      rmSync(folder);
      await post("tags", "abandon").expect(204);
      expect(head()).toBe("main");
      expect((await landings()).testQueue).toMatchObject({ underTest: null, abandoned: [{ worktree: "tags" }] });
      expect(await ticketNow()).toMatchObject({ status: "building", stall: "test_abandoned" });
    });

    it("goes on in the same branch once its ticket is launched again", async () => {
      // Arrange
      await work("tags");
      ticket("tags", { launchMode: "orchestrator" });
      await take("tags");
      await post("tags", "abandon").expect(204);
      const { gaps } = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);

      // Act
      await request(ctx.app).post(`/v1/projects/${id}/tickets/4/move`).send({ status: "building", action: "relaunch" }).expect(200);

      // Assert
      expect(gaps).toEqual([expect.objectContaining({ kind: "stalled", stall: "test_abandoned", fixes: ["relaunch", "deliver"] })]);
      expect(ctx.resumes.at(-1)?.prompt).toContain("--worktree tags in place of --worktree");
      expect((await ticketNow()).stall).toBeNull();
    });

    it("keeps a reminder of the migrations it tested, until « C'est fait »", async () => {
      // Arrange
      await work("tags", { "drizzle/0002_tags.sql": "select 1;\n" });
      await take("tags");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect((await landings()).testQueue?.abandoned).toEqual([{ branch: "wt-tags", worktree: "tags", migrations: ["0002_tags"], abandonedAt: "2026-11-23T10:00:00.000Z" }]);
      await request(ctx.app).post(`/v1/projects/${id}/test-queue/migrations-done`).send({ branch: "wt-tags" }).expect(204);
      expect((await landings()).testQueue?.abandoned).toEqual([]);
    });

    it("undoes an update under way, whose migrations never ran", async () => {
      // Arrange
      await work("tags", { "app.txt": "tags\n", "drizzle/0002_tags.sql": "select 1;\n" });
      onBase("app.txt", "base\n");
      const sha = git(root, "rev-parse", "wt-tags");
      await take("tags");
      expect(problemOf(await post("tags", "problem", { text: "x" }).expect(409)).code).toBe("test_not_ready");
      expect(problemOf(await post("tags", "abandon").expect(409)).code).toBe("checkout_session_working");
      await session("l-1", root, "stopped");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(head()).toBe("main");
      expect(git(root, "status", "--porcelain")).toBe("");
      expect(git(root, "rev-parse", "wt-tags")).toBe(sha);
      expect((await landings()).testQueue).toMatchObject({ underTest: null, abandoned: [] });
    });

    it("names each change not committed, the branch still under test", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "abandon").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "checkout_dirty", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("wt-tags");
      expect(await underTest()).toMatchObject({ state: "testing", since: "2026-11-23T10:00:00.000Z" });
    });

    it("takes a branch whose merge failed out too, never one merging", async () => {
      // Arrange
      await work("tags");
      await take("tags");
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));
      await validated("tags");
      await work("export");

      // Act
      await post("tags", "abandon").expect(204);

      // Assert
      expect(await underTest()).toBeNull();
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-l9", sessionId: "l-9" }));
      await take("export");
      await validated("export");
      expect(problemOf(await post("export", "abandon").expect(409)).code).toBe("merge_started");
    });
  });
});
