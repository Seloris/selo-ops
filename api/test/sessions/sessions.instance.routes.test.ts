import { spawn } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { INSTANCE_TURN_PROMPT } from "../../src/features/sessions/sessions.instance.js";
import { sessionOrchestrators, sessionParents, sessionStops } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildRun, buildRunningStatusFile } from "../factories.js";
import { BUG_MONITOR_ROOT } from "../setup.js";
import { A, B, C, CLAIMED, ENDED, NOW, app, canResume, ctx, full, low, occupy, place, placed, port, read, record, resumedFor, root, seedRecord, session, settled, testBranch, tick, turn, usageIs, worktree, write, useInstanceQueue } from "./sessions.instance.fixture.js";

// `session` BR-118, `server` BR-12 to BR-16: the wait for a project's one instance, its turns and what a session leaves.
describe("the queue of a project's one instance", { timeout: 30_000 }, () => {
  useInstanceQueue();

  describe("GET /v1/instance-queue", () => {
    const working = async () => {
      await session(A, "working");
      ctx.seed.running(buildRunningStatusFile({ sessionId: A, kind: "bg", jobId: "8a34d51d", status: "busy" }));
    };

    it("says yes for a session at work in the background, and for one at rest", async () => {
      // Arrange
      await working();
      await session(B);

      // Act
      const answers = [await canResume(`?session=${A}`), await canResume(`?session=${B}`)];

      // Assert
      expect(answers).toEqual([true, true]);
    });

    it("says no for a session open in a terminal, an unknown one, none, or with the CLI mode off", async () => {
      // Arrange
      await working();
      await session(B, "working");
      ctx.seed.running(buildRunningStatusFile({ sessionId: B, kind: "interactive", status: "busy" }));

      // Act
      const answers = [await canResume(`?session=${B}`), await canResume(`?session=${C}`), await canResume("")];
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);
      answers.push(await canResume(`?session=${A}`));

      // Assert
      expect(answers).toEqual([false, false, false, false]);
    });

    it("says no from a worktree's API, which gives no turn", async () => {
      // Arrange
      await working();
      await session(B);
      rmSync(ctx.code.repo(BUG_MONITOR_ROOT), { recursive: true });
      seedRecord({ places: [place(B)] });

      // Act
      const answer = await canResume(`?session=${A}`);
      await tick();

      // Assert
      expect(answer).toBe(false);
      expect(record()).toMatchObject({ turn: null, places: [{ sessionId: B }] });
      expect(ctx.resumes).toEqual([]);
    });

    it("refuses an empty session with 400", async () => {
      await request(ctx.app).get("/v1/instance-queue?session=").expect(400);
    });
  });

  describe("the wait", () => {
    it("counts as at work, asking nothing, behind another session's browser test", async () => {
      // Arrange
      await session(A);
      seedRecord({ turn: turn(B), places: [place(A)] });

      // Act
      const s = await read(A);

      // Assert
      expect(s).toMatchObject({ state: "working", attention: null, canReply: true, instanceWait: { rank: 1, since: CLAIMED, isForPerson: false, holder: { kind: "session", sessionId: B, since: CLAIMED } } });
    });

    it("asks the person behind a branch under test, its app stopped, and only the first place does", async () => {
      // Arrange
      await session(A);
      await session(B);
      testBranch("report");
      seedRecord({ places: [place(A), place(B)] });

      // Act
      const [first, second] = [await read(A), await read(B)];

      // Assert
      expect(first).toMatchObject({ state: "awaiting-answer", attention: { kind: "question", isRead: false }, canReply: true, instanceWait: { rank: 1, isForPerson: true, holder: { kind: "branch", branch: "report", since: null } } });
      expect(second).toMatchObject({ state: "working", attention: null, instanceWait: { rank: 2, isForPerson: false, holder: { kind: "branch", branch: "report" } } });
    });

    it("asks the person behind an app they run", async () => {
      // Arrange
      await session(A);
      app(root);
      seedRecord({ places: [place(A)] });

      // Act
      const s = await read(A);

      // Assert
      expect(s).toMatchObject({ state: "awaiting-answer", instanceWait: { isForPerson: true, holder: { kind: "app", branch: "main", since: CLAIMED } } });
    });

    it("asks the person behind a program started outside selo, once its ports were looked at", async () => {
      // Arrange
      await session(A);
      seedRecord({ places: [place(A)] });
      await occupy();
      const before = await read(A);

      // Act
      await tick();

      // Assert
      expect(before).toMatchObject({ state: "working", instanceWait: { holder: null } });
      expect(await read(A)).toMatchObject({ state: "awaiting-answer", instanceWait: { isForPerson: true, holder: { kind: "foreign" } } });
      expect(placed()).toEqual([A]);
      expect(ctx.resumes).toEqual([]);
    });

    it("counts as at work while the servers of a loan start again", async () => {
      // Arrange
      await session(A);
      testBranch("report");
      seedRecord({ loan: { from: { kind: "branch", branch: "report", root }, to: B, by: "selo-ops", since: CLAIMED, returningSince: ENDED, servers: [{ name: "srv", mode: "dev" }] }, places: [place(A)] });

      // Act
      await tick();

      // Assert
      expect(await read(A)).toMatchObject({ state: "working", instanceWait: { isForPerson: false, holder: { kind: "branch" } } });
      expect(ctx.resumes).toEqual([]);
    });

    it("is none while its turn still runs, nor with no record", async () => {
      // Arrange
      await session(A, "working");
      await session(B);
      const without = await read(B);
      seedRecord({ turn: turn(C), places: [place(A)] });

      // Act
      const s = await read(A);

      // Assert
      expect(s).toMatchObject({ state: "working", instanceWait: null });
      expect(without).toMatchObject({ state: "turn-ended", instanceWait: null });
    });

    it("raises no event to its orchestrator, whoever it waits for", async () => {
      // Arrange
      const recap = { text: "Attend l'instance", at: ENDED };
      await session(C);
      await ctx.db.insert(sessionOrchestrators).values({ sessionId: C, request: "Prépare la version", launchedAt: ctx.clock.now() });
      await ctx.db.insert(sessionParents).values({ sessionId: A, parentId: C, how: "named", linkedAt: ctx.clock.now() });
      await session(A, "working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      testBranch("report");
      seedRecord({ places: [place(A)] });
      await session(A, "turn-ended", { recap } as Partial<ExportRun>);
      await watch.tick();
      await watch.tick();
      await settled();

      // Assert
      expect(await read(A)).toMatchObject({ state: "awaiting-answer" });
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("its turn", () => {
    it("goes to the first place with one message once the instance is free, the next one waiting", async () => {
      // Arrange
      await session(A);
      await session(B);
      seedRecord({ places: [place(A), place(B)] });

      // Act
      await tick();
      await resumedFor(A);
      await settled();
      await tick();

      // Assert
      expect(ctx.resumes.map((r) => [r.sessionId, r.prompt])).toEqual([[A, INSTANCE_TURN_PROMPT]]);
      expect(record()).toMatchObject({ turn: { sessionId: A, given: "selo-ops" }, places: [{ sessionId: B }] });
      expect(await read(A)).toMatchObject({ state: "working", instanceWait: null });
    });

    it("never gives the session its request (`session` BR-10)", async () => {
      // Arrange
      const asked = buildRun({ phase: "turn-ended", request: "Ajoute un tag" });
      const resumed = buildRun({ request: INSTANCE_TURN_PROMPT, since: ENDED });
      await session(A, "working", {}, { current: resumed, runs: [resumed, asked] });

      // Act
      const s = await read(A);

      // Assert
      expect(s.request).toBe("Ajoute un tag");
    });

    it("waits while a test, a branch under test or an app holds the instance", async () => {
      // Arrange
      await session(A);
      await session(B, "working");

      // Act
      seedRecord({ turn: turn(B), places: [place(A)] });
      await tick();
      testBranch("report");
      seedRecord({ places: [place(A)] });
      await tick();
      write(".git/HEAD", "ref: refs/heads/main\n");
      app(root);
      await tick();

      // Assert
      expect(placed()).toEqual([A]);
      expect(ctx.resumes).toEqual([]);
    });

    it("passes over a session that cannot start, its place kept", async () => {
      // Arrange
      await session(A, "working");
      await session(B);
      seedRecord({ places: [place(A), place(B)] });

      // Act
      await tick();
      await resumedFor(B);

      // Assert
      expect(record()).toMatchObject({ turn: { sessionId: B }, places: [{ sessionId: A }] });
    });

    it.each<[string, () => unknown]>([
      ["the quota is near its limit", () => usageIs({ fiveHour: full, sevenDay: low })],
      ["the CLI mode is off", () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200)],
    ])("gives nothing while %s, the place kept", async (_, hold) => {
      // Arrange
      await session(A);
      seedRecord({ places: [place(A)] });
      await hold();

      // Act
      await tick();

      // Assert
      expect(record()).toMatchObject({ turn: null, places: [{ sessionId: A }] });
      expect(ctx.resumes).toEqual([]);
    });

    it("is sent once across a restart of Selo Ops, one given before it sent then", async () => {
      // Arrange
      await session(A);
      seedRecord({ turn: turn(A, "selo-ops", NOW) });

      // Act
      await ctx.restartedInstanceQueue().tick();
      await resumedFor(A);
      await settled();
      await ctx.restartedInstanceQueue().tick();
      await settled();

      // Assert
      expect(ctx.resumes).toHaveLength(1);
      expect(record().turn).toMatchObject({ sessionId: A });
    });

    it("goes back to its place when the resume fails, the next one served first, then tried again a minute later", async () => {
      // Arrange
      // Its own: a session held off stays so in memory.
      const queue = ctx.restartedInstanceQueue();
      vi.spyOn(console, "error").mockImplementation(() => {});
      await session(A);
      await session(B, "working");
      seedRecord({ places: [place(A), place(B)] });
      ctx.answerResume(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      await queue.tick();
      await vi.waitFor(() => expect(placed()).toEqual([A, B]));
      ctx.answerResume((input) => Promise.resolve({ id: "bg-5678", sessionId: input.sessionId }));
      await queue.tick();
      const early = ctx.resumes.length;
      ctx.clock.set("2026-01-01T10:01:00.000Z");
      await queue.tick();
      await resumedFor(A, 2);

      // Assert
      expect(early).toBe(1);
      expect(record()).toMatchObject({ turn: { sessionId: A }, places: [{ sessionId: B }] });
    });

    it("passes on after 2 minutes with no new run, the place kept", async () => {
      // Arrange
      // Its own: a session held off stays so in memory.
      const queue = ctx.restartedInstanceQueue();
      await session(A);
      await session(B);
      seedRecord({ places: [place(A), place(B)] });
      await queue.tick();
      await resumedFor(A);
      await settled();

      // Act
      ctx.clock.set("2026-01-01T10:02:00.000Z");
      await queue.tick();
      const passed = record();
      await queue.tick();
      await resumedFor(B);

      // Assert
      expect(passed).toMatchObject({ turn: { sessionId: B }, places: [{ sessionId: A }] });
    });

    it("is given back once the resumed session's turn ended, whether it said so or not", async () => {
      // Arrange
      await session(A);
      seedRecord({ places: [place(A)] });
      await tick();
      await resumedFor(A);
      await settled();

      // Act
      ctx.clock.set("2026-01-01T10:20:00.000Z");
      await session(A, "job-done", { updatedAt: "2026-01-01T10:19:00.000Z" });
      await tick();

      // Assert
      expect(record()).toMatchObject({ turn: null, places: [] });
      expect(ctx.resumes).toHaveLength(1);
    });

    it("takes the messages the person queued with it, in one reply", async () => {
      // Arrange
      await session(A);
      seedRecord({ places: [place(A)] });
      await ctx.db.insert(appSettings).values({ key: "queuedReplies", value: { [A]: [{ id: "c4f7a1d8-2e5b-4936-8d0a-6b9e3c1f7a52", prompt: "Ajoute aussi un test", attachments: [], queuedAt: ENDED }] } });

      // Act
      await tick();
      await resumedFor(A);

      // Assert
      expect(ctx.resumes[0]!.prompt).toBe(`${INSTANCE_TURN_PROMPT}\n\nAjoute aussi un test`);
    });

    it("goes to a branch whose place comes first, no session resumed", async () => {
      // Arrange
      await session(A);
      testBranch("report");
      seedRecord({ places: [{ kind: "branch", branch: "report", root, since: CLAIMED }, place(A)] });

      // Act
      await tick();

      // Assert
      expect(record()).toMatchObject({ tested: { branch: "report" }, places: [{ sessionId: A }] });
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("what a session leaves", () => {
    it("keeps a turn taken by `claim` while its session works, and gives it back at its turn's end", async () => {
      // Arrange
      await session(A, "working");
      seedRecord({ turn: turn(A) });

      // Act
      await tick();
      const during = record().turn;
      await session(A);
      await tick();

      // Assert
      expect(during).toMatchObject({ sessionId: A });
      expect(record().turn).toBeNull();
    });

    it("keeps a turn whose session the export last saw before it took it, while its process lives", async () => {
      // Arrange
      await session(A, "turn-ended", { updatedAt: "2026-01-01T09:40:00.000Z" });
      seedRecord({ turn: turn(A) });
      ctx.seed.running(buildRunningStatusFile({ sessionId: A, kind: "bg", jobId: "8a34d51d", status: "busy" }));

      // Act
      await tick();

      // Assert
      expect(record().turn).toMatchObject({ sessionId: A });
    });

    it.each(["claim", "session"])("frees a turn (%s) whose session died before the export saw it again, 2 minutes after it took it", async (how) => {
      // Arrange
      await session(A, "turn-ended", { updatedAt: "2026-01-01T09:40:00.000Z" });

      // Act
      seedRecord({ turn: turn(A, how, "2026-01-01T09:58:01.000Z") });
      await tick();
      const early = record().turn;
      seedRecord({ turn: turn(A, how, "2026-01-01T09:58:00.000Z") });
      await tick();

      // Assert
      expect(early).toMatchObject({ sessionId: A });
      expect(record().turn).toBeNull();
    });

    describe("a command running in the background once its turn ended", () => {
      const running = (status = "running") => ({ backgroundTasks: [{ id: "b1", type: "shell", status, description: "npm run try" }] });
      const alive = () => ctx.seed.running(buildRunningStatusFile({ sessionId: A, kind: "bg", jobId: "8a34d51d", status: "idle" }));

      it("keeps the turn while its process lives", async () => {
        // Arrange
        await session(A, "turn-ended", {}, running());
        alive();
        seedRecord({ turn: turn(A) });

        // Act
        await tick();

        // Assert
        expect(record().turn).toMatchObject({ sessionId: A });
      });

      it.each<[string, () => Promise<unknown>]>([
        ["its process is gone", () => session(A, "turn-ended", {}, running())],
        ["the command ended", async () => { await session(A, "turn-ended", {}, running("completed")); alive(); }],
        ["its work is done", async () => { await session(A, "job-done", {}, running()); alive(); }],
      ])("gives it back once %s", async (_, end) => {
        // Arrange
        await end();
        seedRecord({ turn: turn(A) });

        // Act
        await tick();

        // Assert
        expect(record().turn).toBeNull();
      });
    });

    it.each<[string, () => Promise<unknown>]>([
      ["stopped by the person", async () => ctx.db.insert(sessionStops).values({ sessionId: A, runId: (await session(A, "working")).current!.id, stoppedAt: ctx.clock.now(), isBeforeReply: false })],
      ["archived", async () => { await session(A); await request(ctx.app).put(`/v1/sessions/${A}/archive`).expect(204); }],
      ["closed", () => session(A, "turn-ended", {}, { status: "ended" })],
      ["ended, open until its work is merged (BR-117)", async () => {
        await session(A, "turn-ended", {}, { status: "ended" });
        write(".git/selo/landings/a.json", JSON.stringify({ worktree: A.slice(0, 2), path: worktree(A), branch: "wt-a", baseBranch: "main", sha: "0123abc", subject: "feat(home): report", readyAt: CLAIMED, status: "ready" }));
        expect(await read(A)).toMatchObject({ isClosed: false, state: "turn-ended", instanceWait: null });
      }],
      ["crashed", () => session(A, "stopped", { error: "API Error: overloaded" })],
      ["gone", () => Promise.resolve()],
    ])("frees the turn, then the place, of a session %s", async (_, end) => {
      // Arrange
      await end();

      // Act
      seedRecord({ turn: turn(A) });
      await tick();
      const { turn: held } = record();
      seedRecord({ turn: turn(B, "claim", NOW), places: [place(A)] });
      await tick();

      // Assert
      expect(held).toBeNull();
      expect(placed()).toEqual([]);
      expect(ctx.resumes).toEqual([]);
    });

    it("frees the turn of a session the usage limit stopped, and keeps the place of one that waits", async () => {
      // Arrange
      await usageIs({ fiveHour: full, sevenDay: low });
      const limited = { error: "rate_limit", updatedAt: NOW };
      await session(A, "stopped", limited);
      await session(B, "stopped", limited);
      seedRecord({ turn: turn(A), places: [place(B)] });

      // Act
      await tick();

      // Assert
      expect(record()).toMatchObject({ turn: null, places: [{ sessionId: B }] });
    });

    it("leaves its place when its work ends without the test", async () => {
      // Arrange
      await session(A, "job-done");
      seedRecord({ turn: turn(B, "claim", NOW), places: [place(A)] });

      // Act
      await tick();

      // Assert
      expect(placed()).toEqual([]);
    });

    it("leaves its place on the person's reply", async () => {
      // Arrange
      const file = await session(A);
      seedRecord({ turn: turn(B, "claim", NOW), places: [place(A), place(C)] });

      // Act
      await request(ctx.app).post(`/v1/sessions/${A}/reply`).send({ prompt: "Change le titre", runId: file.current!.id }).expect(204);

      // Assert
      expect(placed()).toEqual([C]);
    });

    it("stops the servers its test started, no other", async () => {
      // Arrange
      const sleeper = () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      const [own, other] = [sleeper(), sleeper()];
      const component = (name: string, pid: number, sessionId: string) => ({ name, mode: "dev", url: `http://127.0.0.1:${String(port)}`, pid, startedAt: new Date().toISOString(), readyAt: ENDED, startedBy: { kind: "session", sessionId } });
      try {
        await session(A, "stopped", { error: "API Error: overloaded" });
        app(worktree(A), [component("srv", own.pid!, A), component("db", other.pid!, B)]);
        seedRecord({ turn: turn(A) });
        const ended = new Promise((done) => own.once("exit", done));

        // Act
        await tick();
        await ended;

        // Assert
        expect(record().turn).toBeNull();
        expect(other.exitCode).toBeNull();
      } finally {
        own.kill();
        other.kill();
      }
    });
  });

  it("writes nothing for a project whose checkouts each have their slot", async () => {
    // Arrange
    await session(A);

    // Act
    await tick();

    // Assert
    expect(existsSync(join(root, ".git/selo/instance.json"))).toBe(false);
  });
});
