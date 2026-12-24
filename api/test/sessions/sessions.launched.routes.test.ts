import { rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionArchiveRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionOrchestrators } from "../../src/features/sessions/sessions.table.js";
import { RunError } from "../../src/features/questions/questions.runner.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { useLaunchedReview, ID, LANDING, SINCE, answer, asked, at, base, ctx, entry, landed, launch, listed, one, openWork, plugins, refusal, root, row, session, settled, url, worktree } from "./sessions.launched.fixture.js";

// `session` BR-109: a guided review launched on a finished session, from its offer to its list.

describe("a guided review launched on a finished session", () => {
  useLaunchedReview();

  describe("the offer", () => {
    it("is made on a finished work not merged, launched with --guided-review or not, archived, stopped after its end or closed", async () => {
      // Arrange
      const { path, done } = await openWork();
      const offers: unknown[] = [(await one()).guidedLaunch];

      // Act
      await session(path, [done], { run: { phase: "turn-ended", request: "/selo-flow:fastlane x --guided-review" } });
      offers.push((await one()).guidedLaunch);
      await session(path, [done], { file: { status: "ended" } });
      offers.push((await one()).guidedLaunch);
      await session(path, [done]);
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const archived = await one();

      // Assert
      expect(offers).toEqual([{ block: null }, { block: null }, { block: null }]);
      expect(archived).toMatchObject({ isArchived: true, guidedLaunch: { block: null }, launchedReview: null });
    });

    it.each<[string, Partial<ExportRun>]>([
      ["at work", { phase: "working" }],
      ["asking a question", { phase: "awaiting-answer", question: "Which one?" }],
      ["waiting for its commit's yes", { phase: "awaiting-commit", pendingCommit: { subject: "feat: x" } }],
      ["interrupted before its end", { phase: "stopped" }],
      ["waiting for its plan's validation", { review: { kind: "plan", reason: null } }],
      ["on a guided review of its own", { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: SINCE, list: { lane: "build", base: null, checks: null, files: [] } } }],
    ])("is never made on a session %s", async (_what, run) => {
      // Arrange
      await openWork({ run });

      // Act / Assert
      expect((await one()).guidedLaunch).toBeNull();
      expect(refusal(await launch())).toEqual([409, "guided_not_offered", "The session takes no guided review"]);
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("is never made without a commit, nor on specs, instructions, changelog and version alone", async () => {
      // Arrange
      const w = worktree("docs");
      await session(w.path, [], { file: { touchedFiles: ["api/src/todo.ts"] } });
      const uncommitted = await one();
      const docs = w.commit("docs: words", { ".planning/pages/home.md": "a\n", "CLAUDE.md": "b\n", "README.md": "c\n", VERSION: "1.2\n", "CHANGELOG.md": "d\n" });
      await session(w.path, [docs]);

      // Act / Assert
      expect(uncommitted.guidedLaunch).toBeNull();
      expect((await one()).guidedLaunch).toBeNull();
    });

    it("is made on Markdown inside a plugin", async () => {
      // Arrange
      const w = worktree("plugin");
      const done = w.commit("feat(flow): rule", { "plugins/flow/.claude-plugin/plugin.json": "{}\n", "plugins/flow/skills/run/SKILL.md": "a\n" });
      await session(w.path, [done]);

      // Act / Assert
      expect((await one()).guidedLaunch).toEqual({ block: null });
    });

    it("is never made on a landing session, but is on an orchestrator that committed", async () => {
      // Arrange
      const w = await openWork();
      await landed("due-date", w.done.sha, w.done.subject);
      ctx.seed.session(buildSessionFile({ sessionId: LANDING, root, current: buildRun({ phase: "job-done", since: at(9), commits: [w.done] }), touchedFiles: ["api/src/todo.ts"] }));
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: ID, request: "x", launchedAt: new Date(SINCE) });

      // Act / Assert
      expect((await one(LANDING)).guidedLaunch).toBeNull();
      expect((await one()).guidedLaunch).toEqual({ block: null });
    });

    it("says why the corrections could not be sent, and refuses the launch with it", async () => {
      // Arrange
      const w = await openWork();
      const blocks: unknown[] = [];
      const blocked = async () => {
        blocks.push((await one()).guidedLaunch?.block);
        expect(refusal(await launch())).toEqual([409, "guided_launch_blocked", blocks.at(-1)]);
      };

      // Act
      plugins("3.9.0");
      await blocked();
      plugins("3.100.0");
      entry("due-date", w.done.sha, "landing");
      await blocked();
      rmSync(join(root, ".git", "selo", "landings", "due-date.json"));
      base.git("worktree", "remove", "--force", w.path);
      await blocked();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      await blocked();

      // Assert
      expect(blocks).toEqual(["plugin_old", "landing", "worktree_gone", "cli_off"]);
      expect(await row()).toBeUndefined();
    });

    it("is made on a work landed whose worktree is gone, by Selo Ops or by hand, even stopped before its end", async () => {
      // Arrange
      const w = await openWork({ run: { phase: "stopped" } });
      base.git("worktree", "remove", "--force", w.path);
      const lost = (await one()).guidedLaunch;
      base.commit(w.done.subject, { "api/src/todo.ts": "one\ntwo\n" }, 10);
      ctx.clock.set("2026-01-01T03:00:00.000Z");

      // Act
      const byHand = (await one()).guidedLaunch;
      await landed("due-date", w.done.sha, w.done.subject);
      const byLanding = (await one()).guidedLaunch;

      // Assert
      expect([lost, byHand, byLanding]).toEqual([null, { block: null }, { block: null }]);
    });

    it("answers 404 for an unknown session and 409 for another run", async () => {
      // Arrange
      await openWork();

      // Act / Assert
      expect((await request(ctx.app).put("/v1/sessions/nobody/launched-review").send({ runId: "x" })).status).toBe(404);
      expect((await launch("run-before")).body).toMatchObject({ status: 409, code: "run_changed" });
      expect((await request(ctx.app).put(url).send({})).status).toBe(400);
    });
  });

  describe("the list", () => {
    it("rebuilds a work not merged from its worktree as it is on disk, in the order of the components", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "web/src/App.tsx": "app\n", "api/test/todo.test.ts": "it()\n", "api/src/todo.ts": "one\ntwo\n", "api/src/old.ts": null, "api/openapi.json": "{}\n", "api/src/client.gen.ts": "gen\n" });
      base.commit("feat(other): elsewhere", { "api/src/other.ts": "other\n" }, 5);
      w.write({ "api/src/todo.ts": "one\ntwo\nthree\n", "api/src/new.ts": "new\n", "api/src/stray.ts": "not the session's\n" });
      await session(w.path, [done], { file: { touchedFiles: ["api/src/new.ts"] } });

      // Act
      await launch().expect(202);
      const run = await asked();
      const preparing = await one();
      run.resolve(answer([{ path: "api/src/client.gen.ts", isGenerated: true }, { path: "api/src/todo.ts", layer: "db", line: "Ajoute l’échéance." }, { path: "api/src/old.ts" }, { path: "web/src/App.tsx" }, { path: "ghost.ts" }]));
      const ready = await settled("ready");

      // Assert
      expect(preparing).toMatchObject({ guidedLaunch: null, launchedReview: { state: "preparing", fileCount: 6, isMerged: false, failure: null } });
      expect(run.input).toMatchObject({ model: "sonnet" });
      expect(run.input.prompt).toContain("+three");
      expect(run.input.prompt).toContain("+new");
      expect(run.input.prompt).toContain("Recap: Échéance ajoutée");
      expect(ready.commitRead).toBeNull();
      expect(ready.list?.base).toBe(base.git("rev-parse", "HEAD^"));
      expect(ready.list?.files.map((f) => [f.path, f.component, f.test, f.kind, f.line])).toEqual([
        ["api/src/todo.ts", "api", false, "changed", "Ajoute l’échéance."],
        ["api/src/new.ts", "api", false, "new", ""],
        ["api/src/old.ts", "api", false, "deleted", "Ce que fait api/src/old.ts"],
        ["api/test/todo.test.ts", "api", true, "new", ""],
        ["web/src/App.tsx", "web", false, "new", "Ce que fait web/src/App.tsx"],
      ]);
      expect((await one()).launchedReview).toMatchObject({ state: "ready", fileCount: 5 });
    });

    it("reads a work landed by a train as the base branch is today, later changes included, a file removed since left out", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n", "api/src/gone.ts": "gone\n", "api/src/old.ts": null });
      const before = base.commit("feat(other): the train's first", { "api/src/other.ts": "other\n" }, 10);
      base.commit(done.subject, { "api/src/todo.ts": "one\ntwo\n", "api/src/gone.ts": "gone\n", "api/src/old.ts": null }, 11);
      const tip = base.commit("fix(other): later", { "api/src/todo.ts": "one\ntwo\nlater\n", "api/src/gone.ts": null, "api/src/unrelated.ts": "x\n" }, 200);
      base.git("worktree", "remove", "--force", w.path);
      await session(w.path, [done]);
      await landed("due-date", done.sha, done.subject);
      ctx.clock.set("2026-01-01T04:00:00.000Z");

      // Act
      await launch().expect(202);
      const run = await asked();
      const preparing = await one();
      run.resolve(answer([]));

      // Assert
      expect(preparing.launchedReview?.isMerged).toBe(true);
      expect(run.input.prompt).toContain("+later");
      expect(await listed()).toEqual([["api/src/old.ts", "deleted"], ["api/src/todo.ts", "changed"]]);
      expect(await row()).toMatchObject({ commitRead: tip.sha, list: { base: before.sha } });
    });

    it("reads a work committed directly on the base branch from its own commits' files alone", async () => {
      // Arrange
      const first = base.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" }, 1);
      base.commit("feat(other): another session's", { "api/src/other.ts": "other\n" }, 2);
      const second = base.commit("fix(todo): due date", { "web/src/App.tsx": "app\n" }, 3);
      await session(root, [first, second]);

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/todo.ts", "changed"], ["web/src/App.tsx", "new"]]);
      expect(await row()).toMatchObject({ commitRead: second.sha, list: { base: base.git("rev-parse", `${first.sha}^`) } });
    });

    it("gives the paths from the checkout's root whatever subfolder the session was opened in", async () => {
      // Arrange
      const w = worktree("sub");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" });
      w.write({ "api/src/new.ts": "new\n" });
      await session(`${w.path}/api`, [done], { file: { touchedFiles: ["src/new.ts"] } });

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/new.ts", "new"], ["api/src/todo.ts", "changed"]]);
    });
  });

  describe("under way", () => {
    it("sends one request for two clicks, together or one after the other", async () => {
      // Arrange
      await openWork();

      // Act
      const both = await Promise.all([launch(), launch()]);
      const run = await asked();
      await launch().expect(202);
      run.resolve(answer([]));
      await settled("ready");
      await launch().expect(202);

      // Assert
      expect(both.map((r) => r.status)).toEqual([202, 202]);
      expect(ctx.todoRuns).toHaveLength(1);
      expect((await row())?.state).toBe("ready");
      expect(ctx.resumes).toEqual([]);
    });

    it("takes the session out of the archive, and puts its archive back once cancelled, its request stopped", async () => {
      // Arrange
      await openWork();
      await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
      ctx.clock.set("2026-01-01T01:00:00.000Z");

      // Act
      await launch().expect(202);
      const run = await asked();
      const during = await one();
      await request(ctx.app).delete(url).expect(204);
      const after = await one();

      // Assert
      expect(during).toMatchObject({ isArchived: false, launchedReview: { state: "preparing" } });
      expect(run.input.signal.aborted).toBe(true);
      expect(after).toMatchObject({ isArchived: true, archivedAt: at(30), launchedReview: null, guidedLaunch: { block: null } });
      expect(await row()).toBeUndefined();
      expect((await request(ctx.app).delete(url)).status).toBe(404);
    });

    it("ends with the person's own archive", async () => {
      // Arrange
      await openWork();
      await launch().expect(202);
      const run = await asked();

      // Act
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);

      // Assert
      expect(run.input.signal.aborted).toBe(true);
      expect(await row()).toBeUndefined();
      expect((await one()).isArchived).toBe(true);
    });

    it("keeps why it failed: too long, refused by Claude, an answer it cannot read, then is tried again", async () => {
      // Arrange
      await openWork();
      const failures: unknown[] = [];
      const failed = async () => {
        const { failure, detail } = await settled("failed");
        failures.push([failure, detail]);
      };

      // Act
      await launch().expect(202);
      await asked();
      await failed();
      const shown = await one();
      await launch().expect(202);
      (await asked(2)).reject(new RunError("run-failed", "Credit balance is too low"));
      await failed();
      await launch().expect(202);
      (await asked(3)).resolve({ answer: "", model: "x", durationMs: 1, tokens: null });
      await failed();
      await launch().expect(202);
      (await asked(4)).resolve(answer([]));
      const ready = await settled("ready");

      // Assert
      expect(failures).toEqual([["timeout", null], ["run_failed", "Credit balance is too low"], ["run_failed", null]]);
      expect(shown).toMatchObject({ guidedLaunch: { block: null }, launchedReview: { state: "failed", failure: "timeout" } });
      expect(ready).toMatchObject({ failure: null, detail: null });
    });

    it("fails with nothing left to read once the generated files are out, and « Fermer » drops it", async () => {
      // Arrange
      const w = worktree("gen");
      const done = w.commit("chore: client", { "web/src/client.gen.ts": "gen\n" });
      await session(w.path, [done]);

      // Act
      await launch().expect(202);
      (await asked()).resolve(answer([{ path: "web/src/client.gen.ts", isGenerated: true }]));
      const { failure } = await settled("failed");
      await request(ctx.app).delete(url).expect(204);

      // Assert
      expect(failure).toBe("nothing_to_read");
      expect((await one()).launchedReview).toBeNull();
    });

    it("starts a request cut by a restart of Selo Ops again, once", async () => {
      // Arrange
      await openWork();
      await launch().expect(202);
      await asked();
      const watch = ctx.restartedWatch();

      // Act
      await watch.tick();
      const again = await asked(2);
      await watch.tick();
      again.resolve(answer([]));

      // Assert
      expect(await listed()).toEqual([["api/src/todo.ts", "changed"], ["api/test/todo.test.ts", "new"]]);
      expect(ctx.todoRuns).toHaveLength(2);
    });
  });
});
