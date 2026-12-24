import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createSessionArchiveRepository } from "../../src/features/sessions/sessions.repository.js";
import { cleanupPreviewSchema } from "../../src/features/projects/projects.schema.js";
import { sessionLaunchedReviews, sessionNames, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { buildSessionFile, rootKeyOf } from "../factories.js";
import { LAUNCHED_SESSION_ID } from "../setup.js";
import { useLaunchedReview, GUIDED, listFile, ok, later, correcting, resumed, REVIEW, CODE, ID, TEST, act, at, base, comment, ctx, gitIn, launch, mergedWork, one, openWork, prepared, read, readings, refusal, root, row, url, validate } from "./sessions.launched.fixture.js";

// `session` BR-111: the corrections a guided review sends.

describe("a guided review launched on a finished session", () => {
  useLaunchedReview();

  describe("once ready", () => {
    describe("the corrections", () => {
      it("reach the reviewed session on its branch, its first word naming the list, its request and title unchanged", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await comment(CODE, "Plus court", "one\n").then(ok);
        const before = await one();
        ctx.clock.set(later(1));

        // Act
        ok(await act("comments/send"));
        await resumed(w);
        const during = await one();

        // Assert
        expect(ctx.launches).toEqual([]);
        expect(ctx.resumes).toHaveLength(1);
        expect(ctx.resumes[0]).toMatchObject({ sessionId: ID, cwd: w.path });
        expect(ctx.resumes[0]!.prompt.startsWith(`/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/due-date-review.json: Guided review: comments on 1 file.\n\n${CODE}: « Plus court »`)).toBe(true);
        expect(ctx.resumes[0]!.prompt).toContain("```diff");
        expect(ctx.resumes[0]!.prompt.endsWith("marked open. --questions none")).toBe(true);
        expect(ctx.resumes[0]!.prompt).not.toContain("--worktree");
        expect(listFile("due-date-review")).toEqual((await row())!.list);
        expect(during).toMatchObject({ request: before.request, launchedReview: { state: "sent", followUpId: null }, guidedReview: { isLaunched: true, isWaiting: false, isResuming: true } });
        expect(during.title.toLowerCase()).toBe(before.title.toLowerCase());
        expect(refusal(await request(ctx.app).delete(url)).slice(0, 2)).toEqual([409, "guided_sent"]);
      });

      it("give way to the session's own list, its later rounds plain replies, until it is « Terminé » again", async () => {
        // Arrange
        const w = await openWork();
        await createSessionArchiveRepository(ctx.db).save({ sessionId: ID, runId: "run-work", archivedAt: new Date(at(30)), archivedWith: null });
        await prepared();
        await validate(TEST).then(ok);
        await comment(CODE, "Plus court").then(ok);
        ok(await act("comments/send"));
        const list = listFile("due-date-review");

        // Act
        const mark = (step: "open" | "done") => ({ guidedReview: { step, file: "x.json", at: later(3), list: { ...list, files: list.files.map((f) => ({ ...f, answer: f.path === CODE ? "Fait" : null })) } } });
        await resumed(w, { phase: "turn-ended", ...mark("open") });
        const back = await one();
        const file = await read(CODE);
        await validate(CODE).then(ok);
        ok(await act("finish"));
        await ctx.watch().tick();
        const held = await row();
        await resumed(w, { phase: "job-done", ...mark("done") });
        await ctx.watch().tick();
        const after = await one();

        // Assert
        expect(back.guidedReview).toMatchObject({ isLaunched: false, isWaiting: true });
        expect(back.guidedReview?.files.map((f) => [f.path, f.state, f.answer, f.comment?.state ?? null])).toEqual([[CODE, "to-read", "Fait", "answered"], [TEST, "validated", null, null]]);
        expect(file.content).toBe("one\ntwo\n");
        expect(ctx.resumes[1]!.prompt).toMatch(/^Guided review: finished, every file is validated\./);
        expect(held?.state).toBe("sent");
        expect([await row(), await readings()]).toEqual([undefined, []]);
        expect(after).toMatchObject({ isArchived: true, launchedReview: null, guidedReview: null });
      });

      it("wait again on the person when the session comes back with no list, its next word the first one's shape", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await validate(CODE, "mine\n").then(ok);
        ok(await act("finish-alone"));
        await resumed(w, { phase: "turn-ended" });

        // Act
        const back = (await one()).guidedReview;
        const res = await act("finish-alone");

        // Assert
        expect(back).toMatchObject({ isLaunched: true, isWaiting: true });
        ok(res);
        expect(ctx.resumes.map((r) => r.prompt)).toEqual(Array(2).fill(GUIDED("due-date-review", `finish without me. The files left are not read, the comments not sent are dropped. The person edited these files, already on disk: ${CODE}. Keep their edits as they are, never rewritten. Mark done, test again what the review changed, then go on to the commit as the lane does.`)));
      });

      it("keep the review open, nothing marked sent, when the reply fails", async () => {
        // Arrange
        await openWork();
        await prepared();
        await comment(CODE, "Plus court").then(ok);
        ctx.answerResume(() => Promise.reject(new Error("boom")));

        // Act
        const res = await act("comments/send");

        // Assert
        expect(res.status).toBe(502);
        expect((await row())?.state).toBe("ready");
        expect((await readings())[0]?.commentSentAt).toBeNull();
      });

      it("are none for an edit put back: the review ends or is dropped, nothing sent nor made", async () => {
        // Arrange
        await openWork();
        await prepared();
        await validate(CODE, "mine\n").then(ok);
        await validate(CODE, "one\ntwo\n").then(ok);
        ok(await request(ctx.app).delete(url));
        const dropped = await row();
        await prepared();
        await validate(TEST).then(ok);
        await validate(CODE, "mine\n").then(ok);
        await validate(CODE, "one\ntwo\n").then(ok);

        // Act
        ok(await act("finish"));

        // Assert
        expect([dropped, await row(), await readings()]).toEqual([undefined, undefined, []]);
        expect([ctx.resumes, ctx.launches]).toEqual([[], []]);
      });

      it("of a merged work go to a new session under it, in a worktree at the commit read, the edits written, the readings carried", async () => {
        // Arrange
        await mergedWork();
        const { commitRead } = (await row())!;
        await validate(CODE, "one\nmine\n").then(ok);
        await validate("api/src/logo.ts").then(ok);
        await validate("api/src/old.ts").then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        const title = (await one()).title;

        // Act
        ok(await act("comments/send"));
        const reviewed = await one();

        // Assert
        const review = gitIn(REVIEW());
        expect(ctx.resumes).toEqual([]);
        expect(ctx.launches).toHaveLength(1);
        expect(ctx.launches[0]!.cwd).toBe(root);
        expect(ctx.launches[0]!.command).toContain(`/selo-flow:fastlane guided ${root}/.git/selo/guided-reviews/due-date-review.json: Guided review: comments on 1 file.\n\n${TEST}: « Couvre le cas vide »`);
        expect(ctx.launches[0]!.command.endsWith(" --worktree due-date-review --questions none")).toBe(true);
        expect(review.git("rev-parse", "HEAD")).toBe(commitRead);
        expect(review.git("status", "--porcelain")).toBe(`M ${CODE}`);
        expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe("one\nmine\n");
        expect(readFileSync(join(root, CODE), "utf8")).toBe("someone else's\n");
        expect(listFile("due-date-review")).toMatchObject({ base: (await row())!.list?.base });
        expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[LAUNCHED_SESSION_ID, ID]]);
        expect((await ctx.db.select().from(sessionNames)).map((n) => n.name)).toEqual([`Relecture : ${title}`]);
        expect((await readings()).map((r) => [r.sessionId, r.path, r.isValidated, r.isEdited, r.commentSentAt !== null, r.hash === createHash("sha256").update(r.path === "api/src/old.ts" ? "guided-review:deleted" : readFileSync(join(REVIEW(), r.path))).digest("hex")]).sort()).toEqual([
          [LAUNCHED_SESSION_ID, "api/src/logo.ts", true, false, false, true],
          [LAUNCHED_SESSION_ID, "api/src/old.ts", true, false, false, true],
          [LAUNCHED_SESSION_ID, CODE, true, true, false, true],
          [LAUNCHED_SESSION_ID, TEST, false, false, true, true],
        ]);
        expect(reviewed).toMatchObject({ guidedReview: null, launchedReview: { state: "sent", isMerged: true, followUpId: LAUNCHED_SESSION_ID } });
      });

      it("of a merged work make no worktree in a folder Claude Code does not trust", async () => {
        // Arrange
        await mergedWork();
        await comment(TEST, "Couvre le cas vide").then(ok);
        const worktrees = gitIn(root).git("worktree", "list", "--porcelain");
        ctx.trust.write({ projects: {} });

        // Act
        const res = await act("comments/send");

        // Assert
        expect(refusal(res).slice(0, 2)).toEqual([409, "folder_not_trusted"]);
        expect(gitIn(root).git("worktree", "list", "--porcelain")).toBe(worktrees);
        expect(existsSync(REVIEW())).toBe(false);
        expect((await row())?.state).toBe("ready");
        expect(ctx.launches).toEqual([]);
      });

      it("of a merged work go on in the new session, never named after its prompt, the files validated staying so", async () => {
        // Arrange
        await mergedWork();
        for (const path of [CODE, "api/src/logo.ts", "api/src/old.ts"]) await validate(path).then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        ok(await act("comments/send"));
        const list = listFile("due-date-review");

        // Act
        const current = correcting(ctx.launches[0]!.command, { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later(3), list } });
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current }));
        ctx.clock.set(later(5));
        const next = await one(LAUNCHED_SESSION_ID);

        // Assert
        expect(next.parentId).toBe(ID);
        expect(next.title).toMatch(/^(#\d+ )?Relecture : add a due date/);
        expect(next.guidedReview).toMatchObject({ isLaunched: false, isWaiting: true });
        expect(next.guidedReview?.files.map((f) => [f.path, f.state])).toEqual([["api/src/logo.ts", "validated"], ["api/src/old.ts", "validated"], [CODE, "validated"], [TEST, "to-read"]]);
        expect((await one()).guidedReview).toBeNull();
      });

      it("of a merged work are sent whatever the quota says, its session archived again as before, and can be reviewed again", async () => {
        // Arrange
        await mergedWork();
        await ctx.db.update(sessionLaunchedReviews).set({ archivedAt: new Date(at(30)) });
        await validate(CODE, "one\nmine\n").then(ok);
        ctx.answerUsage(() => Promise.resolve({ fiveHour: { utilization: 99, resetsAt: later(60) }, sevenDay: null }));

        // Act
        ok(await act("finish-alone"));
        const sent = await one();
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, status: "ended", current: correcting(ctx.launches[0]!.command, { phase: "job-done" }) }));
        ctx.clock.set(later(5));
        const done = await one();
        await launch().expect(202);
        const again = await row();
        await request(ctx.app).delete(url).expect(204);

        // Assert
        expect(ctx.launches).toHaveLength(1);
        expect(sent).toMatchObject({ isArchived: true, archivedAt: at(30), launchedReview: { state: "sent" } });
        expect(done.guidedLaunch).toEqual({ block: null });
        expect(again).toMatchObject({ sentAt: null, followUpId: null, worktree: null });
      });

      it("make no worktree for a merged work's edit put back, nor with the CLI mode off", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

        // Act
        const off = await act("finish-alone");
        await validate(CODE, "one\ntwo\n").then(ok);
        const res = await act("finish-alone");

        // Assert
        expect(refusal(off).slice(0, 2)).toEqual([409, "cli_launch_off"]);
        ok(res);
        expect(existsSync(REVIEW())).toBe(false);
        expect(await row()).toBeUndefined();
        expect(ctx.launches).toEqual([]);
      });

      it("of a merged work keep the review and its worktree through a failed launch, tried again there, or in another once it is gone", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "first\n").then(ok);
        ctx.answerLaunch(() => Promise.reject(new Error("boom")));

        // Act
        const failed = await act("finish-alone");
        const open = await row();
        await validate(CODE, "second\n").then(ok);
        const again = await act("finish-alone");
        const reused = readFileSync(join(REVIEW(), CODE), "utf8");
        base.git("worktree", "remove", "--force", REVIEW());
        ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
        ok(await act("finish-alone"));

        // Assert
        expect([failed.status, again.status]).toEqual([502, 502]);
        expect(open).toMatchObject({ state: "ready", worktree: REVIEW(), sentAt: null });
        expect(reused).toBe("second\n");
        expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review", "due-date-review-2"]);
        expect(readFileSync(join(`${REVIEW()}-2`, CODE), "utf8")).toBe("second\n");
      });

      it("of a merged work leave a clean worktree when the review is dropped after a failed launch", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        ctx.answerLaunch(() => Promise.reject(new Error("boom")));
        expect((await act("finish-alone")).status).toBe(502);

        // Act
        ok(await request(ctx.app).delete(url));

        // Assert
        expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe("");
        expect(await row()).toBeUndefined();
      });

      it("of a merged work hold their worktree from « Nettoyer » until the new session is in it", async () => {
        // Arrange
        await mergedWork();
        await comment(CODE, "Plus court").then(ok);
        const skip = async () => cleanupPreviewSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/worktrees/cleanup`).expect(200)).body).worktrees.map((x) => [x.worktree, x.skip]);

        // Act
        ok(await act("comments/send"));
        const before = await skip();
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command) }));
        await new Promise((resolve) => setImmediate(resolve));
        const entered = await skip();

        // Assert
        expect(before).toEqual([["due-date-review", "guided_review"]]);
        expect(entered).toEqual([["due-date-review", "live_session"]]);
      });

      it("of a detached project's merged work start in its base checkout, its selo files left to selo", async () => {
        // Arrange
        mkdirSync(join(root, ".selo"), { recursive: true });
        renameSync(join(root, "selo.yaml"), join(root, ".selo", "selo.yaml"));
        base.git("commit", "-q", "-am", "chore: detached");
        writeFileSync(join(root, ".git", "info", "exclude"), ".selo/\n");
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);

        // Act
        ok(await act("finish-alone"));

        // Assert
        expect(ctx.launches[0]!.cwd).toBe(root);
        expect(ctx.launches[0]!.command).toContain(" --worktree due-date-review --questions none");
        expect(existsSync(join(REVIEW(), ".selo"))).toBe(false);
        expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe(`M ${CODE}`);
      });
    });
  });
});
