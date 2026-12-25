import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTestQueue, PLUGIN, choose, ctx, entryOf, git, head, later, onBase, pathOf, post, problemOf, root, session, setCli, setProject, take, tick, underTest, work, write } from "./projects.testqueue.fixture.js";

// `project` BR-58: « Tester » and its update.

describe("a branch under test in the main checkout", { timeout: 90_000 }, () => {
  useTestQueue();

  describe("« Tester »", () => {
    it("puts the checkout on the branch itself, updated with the base branch, its work still one commit", async () => {
      // Arrange
      await work("tags");
      onBase("app.txt", "moved\n");
      write(".planning/tickets.json", "{}\n");

      // Act
      const taken = await take("tags");

      // Assert
      expect(taken).toEqual({ branch: "wt-tags", state: "testing", since: "2026-11-23T10:00:00.000Z", passes: 1, conflicts: [], sessionId: null, agent: null, failure: null, problem: null, problemFiles: [], fix: null, instance: null, restartFailure: null });
      expect(await underTest()).toEqual(taken);
      expect((await entryOf("tags"))?.sessionId).toBe("s-tags");
      expect(head()).toBe("wt-tags");
      expect(existsSync(pathOf("tags"))).toBe(false);
      expect(readFileSync(join(root, "app.txt"), "utf8")).toBe("moved\n");
      expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
      expect(git(root, "log", "-1", "--format=%s")).toBe("feat(home): tags");
      expect(existsSync(join(root, ".planning/tickets.json"))).toBe(true);
      expect(ctx.launches).toEqual([]);
    });

    it("names each change not committed, the checkout untouched", async () => {
      // Arrange
      await work("tags");
      write("app.txt", "edited\n");
      write("draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      expect(problem.code).toBe("checkout_dirty");
      expect(problem.files).toEqual([{ file: "app.txt", change: "modified" }, { file: "draft.txt", change: "new" }]);
      expect(head()).toBe("main");
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await underTest()).toBeNull();
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);
    });

    it("names the changes of the branch's own worktree, which cannot be freed", async () => {
      // Arrange
      await work("tags");
      write(".claude/worktrees/tags/draft.txt", "x\n");

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      expect(problem).toMatchObject({ code: "worktree_not_freed", files: [{ file: "draft.txt", change: "new" }] });
      expect(head()).toBe("main");
    });

    it.each([
      ["test_queue_off", () => { setProject({}); }],
      ["branch_not_waiting", async () => { await choose("tags", false); }],
      ["checkout_other_branch", () => { git(root, "switch", "-q", "-c", "spike"); }],
      ["checkout_session_working", () => session("s-free", root, "working")],
      ["session_working", () => session("s-tags", pathOf("tags"), "working")],
      ["branch_under_test", async () => { await work("export"); await take("export"); }],
      ["landing_running", async () => { await work("export"); await choose("export", false); await post("export", "launch").expect(201); }],
      ["plugin_too_old", () => { ctx.seed.plugins(JSON.stringify({ plugins: { "selo-flow@selo": [{ installPath: PLUGIN, version: "3.27.0", scope: "user" }] } })); }],
    ] as [string, () => unknown][])("refuses %s, nothing changed", async (code, arrange) => {
      // Arrange
      await work("tags");
      await arrange();
      const before = [head(), git(root, "rev-parse", "wt-tags")];

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe(code);
      expect([head(), git(root, "rev-parse", "wt-tags")]).toEqual(before);
      expect(existsSync(pathOf("tags"))).toBe(true);
    });

    it("refuses a branch held by its review, and an entry that does not exist", async () => {
      // Arrange
      await work("tags", undefined, { review: { kind: "functional", reason: null, points: [] } });

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("landing_held");
      await post("nope", "test").expect(404);
    });

    it("sees a session launched in the checkout while its checks ran", async () => {
      // Arrange
      await work("tags");
      ctx.answerStop(() => session("s-free", root, "working"));

      // Act, Assert
      expect(problemOf(await post("tags", "test").expect(409)).code).toBe("checkout_session_working");
      expect(head()).toBe("main");
      expect(existsSync(pathOf("tags"))).toBe(true);
      expect(await underTest()).toBeNull();
      expect((await entryOf("tags"))?.test?.isAwaiting).toBe(true);
    });

    it("logs why the plugin failed, as the page says", async () => {
      // Arrange
      await work("tags");
      write(".git/MERGE_HEAD", `${git(root, "rev-parse", "main")}\n`);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

      // Act
      const problem = problemOf(await post("tags", "test").expect(409));

      // Assert
      const logged = warn.mock.calls.map((c) => c.join(" "));
      warn.mockRestore();
      expect(problem.code).toBe("test_failed");
      expect(logged).toEqual([expect.stringContaining("mid-merge")]);
    });

    it("refuses the second of two clicks", async () => {
      // Arrange
      await work("tags");

      // Act
      const answers = await Promise.all([post("tags", "test"), post("tags", "test")]);

      // Assert
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(problemOf(answers.find((r) => r.status === 409)!).code).toBe("test_action_running");
      expect((await underTest())?.passes).toBe(1);
    });

    describe("with a conflict", () => {
      beforeEach(async () => {
        await work("tags", { "app.txt": "tags\n" });
        onBase("app.txt", "base\n");
      });

      it("starts a session in the checkout, and the test once the update is done", async () => {
        // Act
        const taken = await take("tags");

        // Assert
        expect(taken).toMatchObject({ state: "updating", passes: 0, conflicts: ["app.txt"], sessionId: "l-1", agent: "working" });
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.launches[0]).toMatchObject({ cwd: root, isAutoMode: true });
        expect(ctx.launches[0]?.command).toContain("wt-tags");
        expect(ctx.launches[0]?.command).toContain("reference/rules-under-test.md");
        expect(ctx.launches[0]?.command).toContain("reference/rules-landing.md");

        // While it works, nothing else moves the checkout.
        await session("l-1", root, "working");
        write("app.txt", "both\n");
        git(root, "add", "app.txt");
        await later();
        expect((await underTest())?.state).toBe("updating");
        expect(problemOf(await post("tags", "test").expect(409)).code).toBe("checkout_session_working");

        // Its turn over.
        await session("l-1", root, "job-done");
        // Not read as stopped until the next tick runs the update again.
        expect(await underTest()).toMatchObject({ state: "updating", agent: "working", failure: null });
        await tick();
        expect(await underTest()).toMatchObject({ state: "testing", passes: 1, conflicts: [], sessionId: null, failure: null });
        expect(git(root, "rev-list", "--count", "main..HEAD")).toBe("1");
        expect(git(root, "status", "--porcelain")).toBe("");
      });

      it("keeps the update when its session stopped before the end", async () => {
        // Arrange
        await take("tags");
        await session("l-1", root, "stopped");
        expect(await underTest()).toMatchObject({ state: "updating", agent: "working" });

        // Act
        await tick();

        // Assert
        expect(await underTest()).toMatchObject({ state: "updating", conflicts: ["app.txt"], agent: "stopped" });
        expect(problemOf(await post("tags", "validate").expect(409)).code).toBe("test_not_ready");
      });

      it("says why no session started, « Tester » again starting it", async () => {
        // Arrange
        await setCli(false);

        // Act
        const taken = await take("tags");
        await setCli(true);
        const again = await take("tags");

        // Assert
        expect(taken).toMatchObject({ state: "updating", conflicts: ["app.txt"], sessionId: null, failure: { code: "cli_launch_off" } });
        expect(again).toMatchObject({ state: "updating", sessionId: "l-1", failure: null });
      });
    });
  });
});
