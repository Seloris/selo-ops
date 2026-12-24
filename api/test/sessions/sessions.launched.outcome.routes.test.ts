import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { buildSessionFile, rootKeyOf } from "../factories.js";
import { LAUNCHED_SESSION_ID } from "../setup.js";
import { useLaunchedReview, listFile, ok, later, correcting, resumed, REVIEW, CODE, ID, TEST, act, base, comment, ctx, gitIn, guided, mergedWork, one, openWork, prepared, read, readings, refusal, root, row, url, validate } from "./sessions.launched.fixture.js";

// `session` BR-111: the corrections once sent, their outcome unknown or on their way.

describe("a guided review launched on a finished session", () => {
  useLaunchedReview();

  describe("once ready", () => {
    describe("the corrections", () => {
      // A send Claude Code gives no answer to in time, or cut by a restart: whether it went is read from the sessions.
      describe("whose outcome is not known", () => {
        const timeout = () => Promise.reject(new LaunchError("timeout", null));
        const cancel = () => request(ctx.app).delete(url);
        const follow = (current: Partial<ExportRun> = {}) =>
          ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command, current) }));
        const tick = async (minutes: number) => {
          ctx.clock.set(later(minutes));
          await ctx.watch().tick();
        };

        it("of a merged work are the new session's once it shows, never sent twice nor taken back", async () => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          await validate("api/src/logo.ts").then(ok);
          await comment(TEST, "Couvre le cas vide").then(ok);
          ctx.answerLaunch(timeout);
          const { title } = await one();

          // Act
          const sent = await act("comments/send");
          const waiting = (await one()).guidedReview?.isWaiting;
          const refused = [await act("comments/send"), await validate(CODE, "other\n"), await cancel(), await request(ctx.app).put(`/v1/sessions/${ID}/archive`)];
          writeFileSync(join(REVIEW(), CODE), "the session's\n");
          follow();
          await tick(2);

          // Assert
          expect(refusal(sent).slice(0, 2)).toEqual([504, "launch_timeout"]);
          expect(waiting).toBe(false);
          expect(refused.map((r) => refusal(r).slice(0, 2))).toEqual([[409, "guided_not_waiting"], [409, "guided_not_waiting"], [409, "guided_sending"], [409, "guided_sending"]]);
          expect(ctx.launches).toHaveLength(1);
          expect(await row()).toMatchObject({ state: "sent", followUpId: LAUNCHED_SESSION_ID, attempt: null });
          expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe("the session's\n");
          expect((await readings()).map((r) => [r.sessionId, r.path, r.isValidated, r.commentSentAt !== null, r.content]).sort()).toEqual([
            [LAUNCHED_SESSION_ID, "api/src/logo.ts", true, false, null],
            [LAUNCHED_SESSION_ID, CODE, true, false, "mine\n"],
            [LAUNCHED_SESSION_ID, TEST, false, true, "it()\n"],
          ]);
          expect(await one(LAUNCHED_SESSION_ID)).toMatchObject({ parentId: ID, name: `Relecture : ${title}` });
        });

        it("of a merged work can go again once no session came, in the same worktree, or be dropped, that worktree left clean", async () => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          ctx.answerLaunch(timeout);
          await act("finish-alone");
          await tick(1);
          const early = (await row())?.attempt?.isPending;
          await tick(3);

          // Act
          const back = (await one()).guidedReview?.isWaiting;
          const again = await act("finish-alone");
          await tick(4);
          ok(await cancel());

          // Assert
          expect([early, back]).toEqual([true, true]);
          expect(again.status).toBe(504);
          expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review"]);
          expect(gitIn(REVIEW()).git("status", "--porcelain")).toBe("");
          expect(await row()).toBeUndefined();
        });

        it.each<[string, () => void]>([
          ["whose files changed", () => writeFileSync(join(REVIEW(), CODE), "someone's\n")],
          ["with a file of its own", () => writeFileSync(join(REVIEW(), "new.ts"), "new\n")],
          ["whose branch moved", () => void gitIn(REVIEW()).commit("feat: other", { [CODE]: "mine\n" }, 400)],
        ])("of a merged work leave alone a worktree %s", async (_what, touch) => {
          // Arrange
          await mergedWork();
          await validate(CODE, "mine\n").then(ok);
          ctx.answerLaunch(() => Promise.reject(new Error("boom")));
          await act("finish-alone");
          touch();
          const left = readFileSync(join(REVIEW(), CODE), "utf8");

          // Act
          await act("finish-alone");
          ok(await cancel());

          // Assert
          expect(ctx.launches.map((l) => / --worktree (\S+)/.exec(l.command)?.[1])).toEqual(["due-date-review", "due-date-review-2"]);
          expect(readFileSync(join(REVIEW(), CODE), "utf8")).toBe(left);
          expect(gitIn(`${REVIEW()}-2`).git("status", "--porcelain")).toBe("");
        });

        it("to the reviewed session are its once their run shows, after a restart too, the hold kept until it is « Terminé »", async () => {
          // Arrange
          const w = await openWork();
          await prepared();
          await comment(CODE, "Plus court").then(ok);
          ctx.answerResume(timeout);

          // Act
          const sent = await act("comments/send");
          await resumed(w, { phase: "turn-ended" });
          await ctx.restartedWatch().tick();
          const taken = await row();
          await resumed(w, { phase: "job-done" });
          await ctx.watch().tick();

          // Assert
          expect(refusal(sent).slice(0, 2)).toEqual([504, "reply_timeout"]);
          expect(taken).toMatchObject({ state: "sent", attempt: null });
          expect(ctx.resumes).toHaveLength(1);
          expect(await row()).toBeUndefined();
        });

        it("to the reviewed session wait again on the person once no run came, the comments still to send", async () => {
          // Arrange
          await openWork();
          await prepared();
          await comment(CODE, "Plus court").then(ok);
          ctx.answerResume(timeout);
          await act("comments/send");

          // Act
          await tick(4);

          // Assert
          expect((await one()).guidedReview?.isWaiting).toBe(true);
          expect((await readings())[0]?.commentSentAt).toBeNull();
          ok(await cancel());
        });
      });

      it("refuse the archive while they are on their way, a restart meanwhile taking them up", async () => {
        // Arrange
        const w = await openWork();
        await prepared();
        await comment(CODE, "Plus court").then(ok);
        let answered: (job: { id: string; sessionId: string }) => void = () => undefined;
        ctx.answerResume(() => new Promise((resolve) => (answered = resolve)));
        const sending = act("comments/send").then((r) => r);
        await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1), { timeout: 10_000 });

        // Act
        const archived = await request(ctx.app).put(`/v1/sessions/${ID}/archive`);
        await resumed(w);
        await ctx.restartedWatch().tick();
        const taken = await row();
        answered({ id: "bg-1234", sessionId: ID });

        // Assert
        expect(refusal(archived).slice(0, 2)).toEqual([409, "guided_sending"]);
        expect(taken).toMatchObject({ state: "sent", attempt: null });
        ok(await sending);
        expect((await one()).isArchived).toBe(false);
      });

      it("of a merged work show as changed a validated file the new session rewrote as it started", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE).then(ok);
        await comment(TEST, "Couvre le cas vide").then(ok);
        ctx.answerLaunch(() => {
          writeFileSync(join(REVIEW(), CODE), "rewritten\n");
          return Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID });
        });

        // Act
        ok(await act("comments/send"));
        ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: REVIEW(), repo: `${root}/.git`, current: correcting(ctx.launches[0]!.command, { phase: "turn-ended", guidedReview: { step: "open", file: "x.json", at: later(3), list: listFile("due-date-review") } }) }));
        ctx.clock.set(later(5));

        // Assert
        expect((await one(LAUNCHED_SESSION_ID)).guidedReview?.files.find((f) => f.path === CODE)?.state).toBe("changed");
        expect((await readings()).find((r) => r.path === CODE)?.content).toBe("one\ntwo\n");
      });

      it("carry an edit validated just before them", async () => {
        // Arrange
        await mergedWork();
        await comment(TEST, "Couvre le cas vide").then(ok);
        const { hash } = await read(CODE);

        // Act
        const [validated, sent] = await Promise.all([
          request(ctx.app).post(guided("validate")).send({ runId: "run-work", file: { path: CODE, hash, content: "mine\n" } }),
          request(ctx.app).post(guided("comments/send")).send({ runId: "run-work" }),
        ]);

        // Assert
        ok(sent);
        expect(readFileSync(join(REVIEW(), CODE), "utf8") === "mine\n").toBe(validated.status === 204);
      });

      it("of a merged work leave nothing of a worktree git could not make", async () => {
        // Arrange
        await mergedWork();
        await validate(CODE, "mine\n").then(ok);
        const hook = join(root, ".git", "hooks", "post-checkout");
        mkdirSync(dirname(hook), { recursive: true });
        writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });

        // Act
        const failed = await act("finish-alone");
        const left = [base.git("branch", "--list", "worktree-due-date-review"), existsSync(REVIEW()), (await row())?.worktree];
        rmSync(hook);
        ok(await act("finish-alone"));

        // Assert
        expect(refusal(failed).slice(0, 2)).toEqual([502, "git_failed"]);
        expect(left).toEqual(["", false, null]);
        expect(ctx.launches[0]!.command).toContain(" --worktree due-date-review ");
      });

      it("of a merged work give the ticket of their session a request the person can read", async () => {
        // Arrange
        await mergedWork();
        await comment(CODE, "Plus court", "one\n").then(ok);

        // Act
        ok(await act("comments/send"));

        // Assert
        const { tickets } = (await request(ctx.app).get(`/v1/projects/${rootKeyOf(root)}/tickets`).expect(200)).body as { tickets: { sessionId: string | null; fields: { description?: string } }[] };
        expect(tickets.find((x) => x.sessionId === LAUNCHED_SESSION_ID)?.fields.description).toBe(`Corrections de la relecture guidée de « ${(await one()).title} ».`);
      });
    });
  });
});
