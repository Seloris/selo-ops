import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createSessionArchiveRepository } from "../../src/features/sessions/sessions.repository.js";
import { cleanupPreviewSchema } from "../../src/features/projects/projects.schema.js";
import { buildProjectFile, rootKeyOf } from "../factories.js";
import { useLaunchedReview, CODE, ID, LANDING, SINCE, TEST, act, at, base, comment, ctx, entry, guided, launch, mergedWork, one, openWork, prepared, read, readings, refusal, root, row, session, sha, states, url, validate, worktree } from "./sessions.launched.fixture.js";

// `session` BR-110, `project` BR-55: the guided review once ready, and the merge it holds.

describe("a guided review launched on a finished session", () => {
  useLaunchedReview();

  describe("once ready", () => {
    it("waits on the person, « à traiter », its files from the worktree as it is on disk, nothing sent", async () => {
      // Arrange
      const w = await openWork();
      await prepared();

      // Act
      const s = await one();
      w.write({ [CODE]: "one\ntwo\nthree\n" });
      const file = await read(CODE);

      // Assert
      expect(s.state).toBe("job-done");
      expect(s.guidedReview).toMatchObject({ isWaiting: true, isLaunched: true, isResuming: false, base: base.git("rev-parse", "HEAD") });
      expect(s.guidedReview?.files.map((f) => [f.path, f.state])).toEqual([[CODE, "to-read"], [TEST, "to-read"]]);
      expect(s.attention).toEqual({ kind: "guided-review", isRead: false });
      expect(s.guidedLaunch).toBeNull();
      expect(file).toMatchObject({ content: "one\ntwo\nthree\n", base: "one\n", hash: sha("one\ntwo\nthree\n") });
      expect(ctx.resumes).toEqual([]);
    });

    it("reads and writes from the checkout's root for a session opened in a subfolder", async () => {
      // Arrange
      const w = worktree("sub");
      const done = w.commit("feat(todo): due date", { [CODE]: "one\ntwo\n" });
      await session(`${w.path}/api`, [done]);
      await prepared();

      // Act
      const file = await read(CODE);
      const res = await validate(CODE, "one\nmine\n");

      // Assert
      expect(file).toMatchObject({ content: "one\ntwo\n", base: "one\n" });
      expect(res.status).toBe(204);
      expect(readFileSync(join(w.path, CODE), "utf8")).toBe("one\nmine\n");
      expect(await states()).toEqual([[CODE, "validated", true]]);
    });

    it("goes on over a run the person started meanwhile: nothing taken while it works, what changed to read again", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      const { hash } = await read(CODE);

      // Act
      await session(w.path, [w.done], { run: { id: "run-next", phase: "working" } });
      const working = (await one()).guidedReview?.isWaiting;
      const refused = await request(ctx.app).post(guided("finish")).send({ runId: "run-next" });
      w.write({ [CODE]: "one\nTWO\n" });
      await session(w.path, [w.done], { run: { id: "run-next", phase: "turn-ended" } });
      const older = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash } });

      // Assert
      expect(working).toBe(false);
      expect(refusal(refused).slice(0, 2)).toEqual([409, "guided_not_waiting"]);
      expect(refusal(older).slice(0, 2)).toEqual([409, "run_changed"]);
      expect((await one()).guidedReview?.isWaiting).toBe(true);
      expect(await states()).toEqual([[CODE, "changed", false], [TEST, "validated", false]]);
    });

    it("keeps its readings beside an earlier review's done mark, and gives way to one the session came to since", async () => {
      // Arrange
      const list = { lane: "fastlane", base: null, checks: null, files: [{ path: TEST, from: null, component: "api", test: true, kind: "new" as const, line: "x", answer: null }] };
      const w = await openWork({ run: { guidedReview: { step: "done", file: "x.json", at: SINCE, list } } });
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));

      // Act
      const kept = await states();
      const later = new Date(ctx.clock.now().getTime() + 60_000).toISOString();
      await session(w.path, [w.done], { run: { id: "run-next", phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later, list } } });
      const own = (await one()).guidedReview;

      // Assert
      expect(kept).toEqual([[CODE, "validated", false], [TEST, "to-read", false]]);
      expect(own).toMatchObject({ isLaunched: false, at: later });
      expect(own?.files.map((f) => f.path)).toEqual([TEST]);
    });

    it("reads a merged work at the commit of the launch, the edits kept, nothing written nor made", async () => {
      // Arrange
      await mergedWork();
      const worktrees = base.git("worktree", "list");

      // Act
      const file = await read(CODE);
      const [deleted, binary] = [await read("api/src/old.ts"), await read("api/src/logo.ts")];
      const res = await validate(CODE, "one\nmine\n");
      const edited = await read(CODE);
      const again = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash: file.hash, content: "one\nmine\n" } });
      const stale = await request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash: file.hash, content: "other\n" } });
      const commented = await comment(TEST, "Couvre le cas vide", "it.each()\n");
      const binaryRead = await validate("api/src/logo.ts");

      // Assert
      expect(file).toMatchObject({ content: "one\ntwo\n", base: "one\n", seen: null });
      expect(deleted).toMatchObject({ content: null, unreadable: "deleted", base: "old\n" });
      expect(binary).toMatchObject({ content: null, unreadable: "binary" });
      expect([res.status, again.status, commented.status, binaryRead.status]).toEqual([204, 204, 204, 204]);
      expect(refusal(stale).slice(0, 2)).toEqual([409, "guided_file_changed"]);
      expect(edited).toMatchObject({ content: "one\nmine\n", hash: sha("one\nmine\n"), base: "one\n", seen: null });
      expect((await one()).guidedReview?.files.map((f) => [f.path, f.state, f.isEdited, f.comment?.hasEdits ?? null])).toEqual([
        ["api/src/logo.ts", "validated", false, null],
        ["api/src/old.ts", "to-read", false, null],
        [CODE, "validated", true, null],
        [TEST, "commented", false, true],
      ]);
      expect(readFileSync(join(root, CODE), "utf8")).toBe("someone else's\n");
      expect(base.git("worktree", "list")).toBe(worktrees);
      expect(ctx.launches).toEqual([]);
    });

    it("ends with nothing sent once every file is validated, the session archived as before", async () => {
      // Arrange
      await openWork();
      await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
      await prepared();
      await validate(CODE).then((r) => expect(r.status).toBe(204));

      // Act
      const early = await act("finish");
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      const finished = await act("finish");
      const after = await one();

      // Assert
      expect(refusal(early).slice(0, 2)).toEqual([409, "guided_unfinished"]);
      expect(finished.status).toBe(204);
      expect(after).toMatchObject({ isArchived: true, archivedAt: at(30), guidedReview: null, launchedReview: null, guidedLaunch: { block: null } });
      expect([await row(), await readings()]).toEqual([undefined, []]);
      expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
    });

    it("ends without the person, the comments not sent dropped, a merged work's too", async () => {
      // Arrange
      await mergedWork();
      await comment(CODE, "Plus court").then((r) => expect(r.status).toBe(204));

      // Act
      const res = await act("finish-alone");

      // Assert
      expect(res.status).toBe(204);
      expect([await row(), await readings()]).toEqual([undefined, []]);
      expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
    });

    it("is never dropped over edits already written in the work's files", async () => {
      // Arrange
      await openWork();
      await prepared();
      await validate(CODE, "mine\n").then((r) => expect(r.status).toBe(204));

      // Act
      const res = await request(ctx.app).delete(url);

      // Assert
      expect(refusal(res).slice(0, 2)).toEqual([409, "guided_edited"]);
      expect((await row())?.state).toBe("ready");
      expect(await states()).toEqual([[CODE, "validated", true], [TEST, "to-read", false]]);
    });

    it("fails once its work is merged by hand, then is rebuilt as merged, the comments kept", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      await validate(TEST).then((r) => expect(r.status).toBe(204));
      await comment(CODE, "Plus court", "one\n").then((r) => expect(r.status).toBe(204));
      base.commit(w.done.subject, { [CODE]: "one\ntwo\n", [TEST]: "it()\n" }, 10);
      base.git("worktree", "remove", "--force", w.path);
      ctx.clock.set(at(200));

      // Act
      await ctx.watch().tick();
      const failed = await one();
      await prepared();
      const rebuilt = await one();

      // Assert
      expect(failed).toMatchObject({ guidedReview: null, launchedReview: { state: "failed", failure: "merged", isMerged: true } });
      expect(rebuilt.launchedReview).toMatchObject({ state: "ready", isMerged: true });
      expect(rebuilt.guidedReview?.files.map((f) => [f.path, f.state, f.comment])).toEqual([[CODE, "commented", { text: "Plus court", state: "kept", hasEdits: false }], [TEST, "to-read", null]]);
    });

    it("fails once its worktree went without a merge", async () => {
      // Arrange
      const w = await openWork();
      await prepared();
      base.git("worktree", "remove", "--force", w.path);

      // Act
      await ctx.watch().tick();

      // Assert
      expect((await one()).launchedReview).toMatchObject({ state: "failed", failure: "worktree_gone" });
    });

    it("refuses an archive that would leave the person's edits uncommitted in the work's files, until they are put back", async () => {
      // Arrange
      await openWork();
      await prepared();
      await validate(CODE, "mine\n").then((r) => expect(r.status).toBe(204));
      const archive = () => request(ctx.app).put(`/v1/sessions/${ID}/archive`);

      // Act
      const refused = await archive();
      const kept = [(await one()).isArchived, (await row())?.state];
      await validate(CODE, "one\ntwo\n");
      await archive().expect(204);

      // Assert
      expect(refusal(refused).slice(0, 2)).toEqual([409, "guided_edited"]);
      expect(kept).toEqual([false, "ready"]);
      expect(await row()).toBeUndefined();
    });
  });

  // `project` BR-55.
  describe("the merge hold", () => {
    const project = () => `/v1/projects/${rootKeyOf(root)}`;
    const merge = () => request(ctx.app).post(`${project()}/landings/due-date/launch`).send({});
    const landing = async () => ((await request(ctx.app).get(`${project()}/landings`).expect(200)).body as { entries: { worktree: string; isHeld: boolean; isInGuidedReview: boolean }[] }).entries.map((e) => [e.worktree, e.isHeld, e.isInGuidedReview]);
    const registered = async (options?: Parameters<typeof openWork>[0]) => {
      const w = await openWork(options);
      ctx.seed.project(buildProjectFile({ root: w.path, repo: `${root}/.git`, branch: "worktree-due-date", baseBranch: "main" }));
      entry("due-date", w.done.sha, "ready");
      return w;
    };

    it("lands the entry by nobody from the click: « Merger », a train, Selo Ops' own landing; freed once the review ends", async () => {
      // Arrange
      await registered();
      await request(ctx.app).put(`${project()}/settings`).send({ SELO_MERGE: "auto" }).expect(200);
      const other = worktree("other");
      const done = other.commit("feat(other): x", { "api/src/other.ts": "x\n" });
      entry("other", done.sha, "ready");
      const before = await landing();

      // Act
      await launch().expect(202);
      const alone = await merge();
      const train = await request(ctx.app).post(`${project()}/landings/train`).send({ worktrees: ["due-date", "other"] });
      const held = [await landing(), (await one()).landingEntry];
      rmSync(join(root, ".git", "selo", "landings", "other.json"));
      await ctx.app.autoLanding().tick();
      const launchedWhileHeld = [...ctx.launches];
      await request(ctx.app).delete(url).expect(204);
      await ctx.app.autoLanding().tick();

      // Assert
      expect(before).toEqual([["due-date", false, false], ["other", false, false]]);
      expect([alone, train].map((r) => refusal(r).slice(0, 2))).toEqual([[409, "landing_guided_review"], [409, "landing_guided_review"]]);
      expect(held).toEqual([[["due-date", false, true], ["other", false, false]], expect.objectContaining({ status: "ready", isHeld: false, isInGuidedReview: true })]);
      expect(launchedWhileHeld).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses « Valider et merger », its own review left waiting, until the guided one ends, by an archive too", async () => {
      // Arrange
      await registered({ run: { review: { kind: "code", reason: "migration" } } });
      const validateReview = () => request(ctx.app).post(`/v1/sessions/${ID}/review/validate`).send({ runId: "run-work" });
      await launch().expect(202);

      // Act
      const during = await validateReview();
      const waiting = (await one()).review?.isValidated;
      await request(ctx.app).delete(url).expect(204);
      await launch().expect(202);
      const heldAgain = await landing();
      await request(ctx.app).put(`/v1/sessions/${ID}/archive`).expect(204);
      const freed = await landing();
      await request(ctx.app).delete(`/v1/sessions/${ID}/archive`).expect(204);
      const merged = await merge();

      // Assert
      expect(refusal(during).slice(0, 2)).toEqual([409, "landing_guided_review"]);
      expect(waiting).toBe(false);
      expect([heldAgain, freed]).toEqual([[["due-date", false, true]], [["due-date", false, false]]]);
      expect(merged.status).toBe(201);
    });

    it("refuses the review clicked while a landing of its worktree starts, the landing going on", async () => {
      // Arrange
      await registered();
      let started: (job: { id: string; sessionId: string }) => void = () => undefined;
      ctx.answerLaunch(() => new Promise((resolve) => (started = resolve)));
      const merging = merge().then((r) => r);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1), { timeout: 10_000 });

      // Act
      const res = await launch();
      const held = await row();
      started({ id: "bg-1234", sessionId: LANDING });

      // Assert
      expect(refusal(res)).toEqual([409, "guided_launch_blocked", "landing"]);
      expect(held).toBeUndefined();
      expect((await merging).status).toBe(201);
      expect(ctx.todoRuns).toHaveLength(0);
    });

    it("leaves the worktree to « Nettoyer » only once the review ends", async () => {
      // Arrange
      const w = worktree("due-date");
      const done = w.commit("feat(todo): due date", { "api/src/todo.ts": "one\ntwo\n" });
      base.commit(done.subject, { "api/src/todo.ts": "one\ntwo\n" }, 10);
      await session(w.path, [done], { file: { status: "ended" } });
      const skip = async () => cleanupPreviewSchema.parse((await request(ctx.app).get(`${project()}/worktrees/cleanup`).expect(200)).body).worktrees.map((x) => [x.worktree, x.skip]);

      // Act
      await launch().expect(202);
      const held = await skip();
      await request(ctx.app).delete(url).expect(204);

      // Assert
      expect(held).toEqual([["due-date", "guided_review"]]);
      expect(await skip()).toEqual([["due-date", null]]);
    });
  });
});
