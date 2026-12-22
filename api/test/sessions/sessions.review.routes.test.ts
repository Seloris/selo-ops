import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { landingCommandOf } from "../../src/features/launches/launches.prompt.js";
import type { ExportReview, ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { sessionArchives, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `session` BR-93, BR-94, `project` BR-20, app FR-36, FR-41: a work's review, its hold on the landing, its validation and
// its corrections (a fake launcher here: the replies are recorded resumes, never `claude`).

const WORK_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const OTHER_ID = "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a";
const PARENT_ID = "3e4f5a6b-7c8d-4e9f-0a1b-2c3d4e5f6a7b";
const WORKTREE = "tag-filter";
const SHA = "a1b2c3d";
const POINTS = ["The tag filter keeps its choice on reload", "An empty tag list hides the filter"];
const slash = (path: string) => path.replace(/\\/g, "/");

describe("reviews", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let projectId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo("ledger-api"));
    projectId = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  });

  const pathOf = (name: string) => `${root}/.claude/worktrees/${name}`;
  // `project` BR-07: git's record of the worktree, its project file, and its landing entry as landing.mjs writes it.
  const entry = (name: string, rec: Record<string, unknown> = {}) => {
    mkdirSync(join(root, ".git", "worktrees", name), { recursive: true });
    writeFileSync(join(root, ".git", "worktrees", name, "gitdir"), `${pathOf(name)}/.git\n`);
    ctx.seed.project(buildProjectFile({ root: pathOf(name), repo: `${root}/.git`, branch: name, baseBranch: "main" }));
    mkdirSync(join(root, ".git", "selo", "landings"), { recursive: true });
    const e = { worktree: name, path: pathOf(name), branch: name, baseBranch: "main", sha: SHA, subject: `feat(home): ${name}`, body: "", files: ["src/a.ts"], changelog: null, blueprint: null, readyAt: "2026-01-01T10:00:00.000Z", status: "ready", reason: null, ...rec };
    writeFileSync(join(root, ".git", "selo", "landings", `${name}.json`), JSON.stringify(e));
  };
  const heldEntry = (name = WORKTREE, rec: Record<string, unknown> = {}) => entry(name, { review: { kind: "functional", reason: "2 choix pris sans toi", points: POINTS }, ...rec });
  // A CLI session of the export, its process ended, in the worktree unless `folder` says otherwise.
  const work = async (phase: ExportRun["phase"], review: ExportReview | undefined, { sessionId = WORK_ID, folder = pathOf(WORKTREE), run = {} }: { sessionId?: string; folder?: string; run?: Partial<ExportRun> } = {}) => {
    const current = buildRun({ phase, commits: [{ sha: SHA, subject: "feat(home): tag filter" }], ...(review === undefined ? {} : { review }), ...run });
    const file: SessionFile = buildSessionFile({ sessionId, root: folder, repo: `${root}/.git`, current, runs: [current] });
    ctx.seed.session(file);
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: `bg-${sessionId.slice(0, 4)}`, bridgeSessionId: null, desktopSessionId: null }]);
    return file;
  };
  const list = async (): Promise<Session[]> => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).sessions;
  const one = async (id = WORK_ID) => (await list()).find((s) => s.id === id)!;
  const landings = async () => (await request(ctx.app).get(`/v1/projects/${projectId}/landings`).expect(200)).body.entries as { worktree: string; isHeld: boolean; review: unknown }[];
  const validate = (runId: string, id = WORK_ID) => request(ctx.app).post(`/v1/sessions/${id}/review/validate`).send({ runId });
  const corrections = (body: object, id = WORK_ID) => request(ctx.app).post(`/v1/sessions/${id}/review/corrections`).send(body);
  const comment = (body: object, id = WORK_ID) => request(ctx.app).post(`/v1/sessions/${id}/review/comments`).send(body);
  const codeOf = (res: request.Response) => (res.body as ProblemDetails).code;
  const notifications = async () => (await request(ctx.app).get("/v1/notifications").expect(200)).body.notifications as { sessionId: string; state: string }[];

  describe("GET /v1/sessions", () => {
    it("reads a « Job done » whose footer asks a review as one waiting, its points from its held entry (`session` BR-93, `project` BR-20)", async () => {
      // Arrange
      heldEntry();
      await work("job-done", { kind: "functional", reason: "2 choix pris sans toi" });

      // Act
      const session = await one();

      // Assert
      expect(session.state).toBe("job-done");
      expect(session.review).toEqual({ kind: "functional", reason: "2 choix pris sans toi", points: POINTS, isValidated: false, pass: 1, reviewedSha: null });
      expect(session.landingEntry).toEqual({ worktree: WORKTREE, status: "ready", isHeld: true, sha: SHA, review: { kind: "functional", reason: "2 choix pris sans toi", points: POINTS }, isReviewUnreadable: false, isInGuidedReview: false, isAwaitingTest: false, untestedMigrations: [] });
    });

    it("reads `none` with its reason, its entry not held", async () => {
      // Arrange
      entry(WORKTREE, { review: { kind: "none", reason: "rien de risqué", points: [] } });
      await work("job-done", { kind: "none", reason: "rien de risqué" });

      // Act
      const session = await one();

      // Assert
      expect(session.review).toMatchObject({ kind: "none", reason: "rien de risqué", points: [] });
      expect(session.landingEntry?.isHeld).toBe(false);
    });

    it("reads no review from an older export with no Review line, nor from an entry with none", async () => {
      // Arrange
      entry(WORKTREE);
      await work("job-done", undefined);

      // Act
      const session = await one();

      // Assert
      expect(session.review).toBeNull();
      expect(session.landingEntry?.isHeld).toBe(false);
    });

    it("reads a Review line of an unknown kind as none: « Terminé »", async () => {
      // Arrange
      const current = buildRun({ phase: "job-done" });
      ctx.seed.session(buildSessionFile({ sessionId: WORK_ID, root, current: { ...current, review: { kind: "later", reason: "x" } } as unknown as ExportRun, runs: [] }));

      // Act / Assert
      expect((await one()).review).toBeNull();
    });

    it("reads a review only on « Job done »", async () => {
      // Arrange
      await work("turn-ended", { kind: "code", reason: "migration" });

      // Act / Assert
      expect((await one()).review).toBeNull();
    });

    it("holds an entry whose review is malformed or of an unknown kind as unreadable, never skipped, and none with no review at all", async () => {
      // Arrange
      entry(WORKTREE, { review: { kind: "later", reason: 3 } });
      entry("other", { sha: "e5f6a7b", review: null });

      // Act
      const entries = await landings();
      const res = await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`).send({});

      // Assert
      expect(entries).toEqual([
        expect.objectContaining({ worktree: "other", review: null, isReviewUnreadable: false, isHeld: false }),
        expect.objectContaining({ worktree: WORKTREE, review: null, isReviewUnreadable: true, isHeld: true }),
      ]);
      expect([res.status, codeOf(res)]).toEqual([409, "landing_held"]);
    });
  });

  describe("the hold (`project` BR-20)", () => {
    it("serves a held entry with its review, and refuses its landing, alone or in a train", async () => {
      // Arrange
      heldEntry();
      entry("other", { sha: "e5f6a7b" });

      // Act
      const entries = await landings();
      const alone = await request(ctx.app).post(`/v1/projects/${projectId}/landings/${WORKTREE}/launch`).send({});
      const train = await request(ctx.app).post(`/v1/projects/${projectId}/landings/train`).send({ worktrees: [WORKTREE, "other"] });

      // Assert
      expect(entries.find((e) => e.worktree === WORKTREE)).toMatchObject({ isHeld: true, review: { kind: "functional", reason: "2 choix pris sans toi", points: POINTS } });
      expect([alone.status, codeOf(alone)]).toEqual([409, "landing_held"]);
      expect([train.status, codeOf(train)]).toEqual([409, "landing_held"]);
      expect(ctx.launches).toEqual([]);
    });

    it("carries the validation on to the entry its validated landing registers again (its resync), kept once the landing ended", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await validate(file.current!.id).expect(200);
      const landingRun = buildRun({ phase: "working" });
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, current: landingRun, runs: [landingRun] }));

      // Act
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 60_000).toISOString());
      heldEntry(WORKTREE, { sha: "b2c3d4e", readyAt: ctx.clock.now().toISOString() });
      const during = (await one()).landingEntry?.isHeld;
      const ended = buildRun({ id: landingRun.id, phase: "job-done" });
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root, current: ended, runs: [ended] }));

      // Assert
      expect(during).toBe(false);
      expect((await one()).landingEntry?.isHeld).toBe(false);
      expect((await landings())[0]?.isHeld).toBe(false);
    });
  });

  describe("POST /v1/sessions/:id/review/validate (`session` BR-94)", () => {
    it("records the review validated, lifts the hold and starts the landing of its entry", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "2 choix pris sans toi" });

      // Act
      const res = await validate(file.current!.id).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "started", refusal: null });
      expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf(WORKTREE)]);
      const session = await one();
      expect(session.review?.isValidated).toBe(true);
      expect(session.landingEntry?.isHeld).toBe(false);
    });

    it("clears the line comments it validates over, so that none comes back in the next review or its corrections", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "migration" });
      await comment({ file: "src/a.ts", line: 3, text: "Un" }).expect(201);

      // Act
      await validate(file.current!.id).expect(200);
      const { comments } = (await request(ctx.app).get(`/v1/sessions/${WORK_ID}/review/comments`).expect(200)).body as { comments: unknown[] };

      // Assert
      expect(comments).toEqual([]);
    });

    it("validates a work with no entry alone", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "migration" });

      // Act
      const res = await validate(file.current!.id).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "none", refusal: null });
      expect(ctx.launches).toEqual([]);
      expect((await one()).review?.isValidated).toBe(true);
    });

    it("validates a failed entry's commit without landing it", async () => {
      // Arrange
      heldEntry(WORKTREE, { status: "failed", reason: "conflict" });
      entry("other", { sha: "e5f6a7b" });
      const file = await work("job-done", { kind: "functional", reason: "x" });

      // Act
      const res = await validate(file.current!.id).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "none", refusal: null });
      expect((await landings()).find((e) => e.worktree === WORKTREE)?.isHeld).toBe(false);
    });

    it.each<[string, ExportReview | undefined]>([
      ["`none`", { kind: "none", reason: null }],
      ["no Review line", undefined],
    ])("refuses a run with %s, 409 review_not_pending", async (_, review) => {
      // Arrange
      const file = await work("job-done", review);

      // Act
      const res = await validate(file.current!.id);

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "review_not_pending"]);
    });

    it("refuses a second validation and a run the page did not show", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "migration" });
      await validate(file.current!.id).expect(200);

      // Act
      const again = await validate(file.current!.id);
      const stale = await validate("run-old");

      // Assert
      expect(codeOf(again)).toBe("review_not_pending");
      expect([stale.status, codeOf(stale)]).toEqual([409, "run_changed"]);
    });

    it("validates again a run whose entry a resync held again under a new commit", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await validate(file.current!.id).expect(200);
      heldEntry(WORKTREE, { sha: "b2c3d4e" });
      const heldAgain = (await one()).landingEntry?.isHeld;

      // Act
      await validate(file.current!.id).expect(200);

      // Assert
      expect(heldAgain).toBe(true);
      expect((await one()).landingEntry?.isHeld).toBe(false);
    });

    it("sends a plan's build as a reply, `--worktree` left out outside a worktree", async () => {
      // Arrange
      const file = await work("job-done", { kind: "plan", reason: "plan à relire" }, { folder: root, run: { blueprint: "2026-12-10-tags" } });

      // Act
      const res = await validate(file.current!.id).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "none", refusal: null });
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["/selo-flow:pilot .planning/blueprints/2026-12-10-tags.md --questions none"]);
      expect(ctx.launches).toEqual([]);
    });

    it("validates a held entry whose session's run moved on with no review, lifting the hold", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      // The person replied after the footer: a later run, its footer with no Review line.
      await work("job-done", undefined, { run: { id: "run-second" } });
      const before = await one();

      // Act
      const res = await validate(file.current!.id).expect(200);

      // Assert
      expect(before.review).toBeNull();
      expect(before.landingEntry?.isHeld).toBe(true);
      expect(res.body).toEqual({ landing: "started", refusal: null });
      expect((await one()).landingEntry?.isHeld).toBe(false);
    });

    it("refuses a held entry while its session works on corrections, nothing launched", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await work("working", undefined, { run: { id: "run-second" } });

      // Act
      const res = await validate(file.current!.id);

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "run_changed"]);
      expect(ctx.launches).toEqual([]);
    });

    it("sends a held entry's corrections on the session's current run", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await work("turn-ended", undefined, { run: { id: "run-second" } });

      // Act
      await corrections({ runId: file.current!.id, text: "Renommer" }).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual([`/selo-flow:pilot fix Renommer --review --worktree ${WORKTREE} --questions none`]);
    });

    it("refuses an entry registered again since the commit shown, 409 entry_changed, nothing validated", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${WORK_ID}/review/validate`).send({ runId: file.current!.id, sha: "b2c3d4e" });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([409, "entry_changed"]);
      expect((await one()).landingEntry?.isHeld).toBe(true);
      expect(ctx.launches).toEqual([]);
    });

    it("keeps the validation when the landing's launch is refused, its code returned", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      // Another landing of the project starts first (`session` BR-49).
      entry("other", { sha: "e5f6a7b" });
      await request(ctx.app).post(`/v1/projects/${projectId}/landings/other/launch`).send({}).expect(201);

      // Act
      const res = await request(ctx.app).post(`/v1/sessions/${WORK_ID}/review/validate`).send({ runId: file.current!.id, sha: SHA }).expect(200);

      // Assert
      expect(res.body).toEqual({ landing: "refused", refusal: "landing_running" });
      expect(ctx.launches.map((l) => l.command)).toEqual([landingCommandOf("other")]);
      const session = await one();
      expect(session.review?.isValidated).toBe(true);
      expect(session.landingEntry?.isHeld).toBe(false);
    });
  });

  describe("POST /v1/sessions/:id/review/corrections (`session` BR-94, sessions-live FR-217)", () => {
    it("sends the points, the line comments and the text as a fix in its worktree, clears the comments, the entry still held", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional+code", reason: "x" });
      await comment({ file: "src/a.ts", line: 12, text: "« À vérifier » si vide" }).expect(201);

      // Act
      await corrections({ runId: file.current!.id, points: [{ text: POINTS[0], instead: "Le filtre suit le projet" }, { text: POINTS[1] }], text: "Garder le filtre par projet" }).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual([`/selo-flow:pilot fix ${POINTS[0]!} — instead: Le filtre suit le projet; ${POINTS[1]!}; src/a.ts:12 — « À vérifier » si vide; Garder le filtre par projet --review --worktree ${WORKTREE} --questions none`]);
      expect((await request(ctx.app).get(`/v1/sessions/${WORK_ID}/review/comments`).expect(200)).body).toEqual({ comments: [] });
      expect((await landings())[0]?.isHeld).toBe(true);
    });

    it("reads the review coming back as its second pass, since the commit reviewed", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "x" });
      await corrections({ runId: file.current!.id, text: "Renommer" }).expect(204);

      // Act
      await work("job-done", { kind: "code", reason: "x" }, { run: { id: "run-second", commits: [{ sha: "f0e1d2c", subject: "fix(home): rename" }] } });
      const session = await one();

      // Assert
      expect(session.review).toMatchObject({ pass: 2, reviewedSha: SHA, isValidated: false });
    });

    it("reads a second pass coming back `none` as « Terminé », its re-registered entry no longer held", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await corrections({ runId: file.current!.id, text: "Renommer" }).expect(204);

      // Act
      entry(WORKTREE, { sha: "f0e1d2c", review: { kind: "none", reason: "corrections faites", points: [] } });
      await work("job-done", { kind: "none", reason: "corrections faites" }, { run: { id: "run-second", commits: [{ sha: "f0e1d2c", subject: "feat(home): tag filter" }] } });
      const session = await one();

      // Assert
      expect(session.review).toMatchObject({ kind: "none", pass: 2 });
      expect(session.landingEntry?.isHeld).toBe(false);
    });

    it("names a removed line's comment by its side", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "x" });
      await comment({ file: "src/a.ts", side: "old", line: 12, text: "Garder" }).expect(201);
      await comment({ file: "src/a.ts", side: "new", line: 12, text: "Renommer" }).expect(201);

      // Act
      await corrections({ runId: file.current!.id }).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual([`/selo-flow:pilot fix src/a.ts:12 (removed line) — Garder; src/a.ts:12 — Renommer --review --worktree ${WORKTREE} --questions none`]);
    });

    it("starts the passes again once the review is validated", async () => {
      // Arrange
      const file = await work("job-done", { kind: "code", reason: "x" });
      await corrections({ runId: file.current!.id, text: "Renommer" }).expect(204);
      const second = await work("job-done", { kind: "code", reason: "x" }, { run: { id: "run-second" } });
      await validate(second.current!.id).expect(200);

      // Act
      await work("job-done", { kind: "code", reason: "y" }, { run: { id: "run-third" } });

      // Assert
      expect((await one()).review).toMatchObject({ pass: 1, reviewedSha: null, isValidated: false });
    });

    it("refuses nothing to send, 422 corrections_empty", async () => {
      // Arrange
      const file = await work("job-done", { kind: "functional", reason: "x" });

      // Act
      const res = await corrections({ runId: file.current!.id });

      // Assert
      expect([res.status, codeOf(res)]).toEqual([422, "corrections_empty"]);
      expect(ctx.resumes).toEqual([]);
    });

    it("sends a plan's correction as a revision of its blueprint", async () => {
      // Arrange
      const file = await work("job-done", { kind: "plan", reason: "plan" }, { run: { blueprint: "2026-12-10-tags" } });

      // Act
      await corrections({ runId: file.current!.id, text: "Une seule étape" }).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["/selo-flow:blueprint revise .planning/blueprints/2026-12-10-tags.md: Une seule étape"]);
    });
  });

  describe("line comments (sessions-live FR-216)", () => {
    it("adds, edits and removes a comment, oldest first", async () => {
      // Arrange
      await work("job-done", { kind: "code", reason: "x" });
      const first = (await comment({ file: "src/a.ts", line: 3, text: "Un" }).expect(201)).body as { id: string };
      await comment({ file: "src/b.ts", line: 9, text: "Deux" }).expect(201);

      // Act
      const edited = await request(ctx.app).patch(`/v1/sessions/${WORK_ID}/review/comments/${first.id}`).send({ text: "Un bis" }).expect(200);
      await request(ctx.app).delete(`/v1/sessions/${WORK_ID}/review/comments/${first.id}`).expect(204);
      const gone = await request(ctx.app).delete(`/v1/sessions/${WORK_ID}/review/comments/${first.id}`);
      const { comments } = (await request(ctx.app).get(`/v1/sessions/${WORK_ID}/review/comments`).expect(200)).body as { comments: { text: string }[] };

      // Assert
      expect(edited.body).toMatchObject({ id: first.id, file: "src/a.ts", line: 3, text: "Un bis" });
      expect(gone.status).toBe(404);
      expect(comments.map((c) => c.text)).toEqual(["Deux"]);
    });

    it("refuses a comment on a session that does not exist, and a line that is no line", async () => {
      // Act
      const unknown = await comment({ file: "src/a.ts", line: 1, text: "x" }, "nope");
      await work("job-done", { kind: "code", reason: "x" });
      const badLine = await comment({ file: "src/a.ts", line: 0, text: "x" });

      // Assert
      expect(unknown.status).toBe(404);
      expect(badLine.status).toBe(400);
    });
  });

  describe("notifications (app FR-36, FR-41)", () => {
    it("raises « Review attendue » while the notify choice was never saved, and nothing for a « Terminé »", async () => {
      // Arrange
      await work("working", undefined);
      await work("working", undefined, { sessionId: OTHER_ID, folder: root });
      const watch = ctx.watch();
      await watch.tick();

      // Act
      await work("job-done", { kind: "functional", reason: "x" });
      await work("job-done", { kind: "none", reason: "rien" }, { sessionId: OTHER_ID, folder: root });
      await watch.tick();

      // Assert
      expect((await notifications()).map((n) => [n.sessionId, n.state])).toEqual([[WORK_ID, "awaiting-review"]]);
      expect((await request(ctx.app).get("/v1/notify").expect(200)).body).toMatchObject({ states: ["awaiting-review"] });
    });

    it("adds « Review attendue » once to a choice saved before it, a project on « Aucune » left as it is, the next save deciding", async () => {
      // Arrange
      await createAppSettingsRepository(ctx.db).write("notifyChoice", { states: ["stopped"], flagged: [], notify: [], projects: { p: { mode: "custom", states: ["turn-ended"] }, q: { mode: "none", states: [] } } });

      // Act
      const read = (await request(ctx.app).get("/v1/notify").expect(200)).body as unknown;
      await request(ctx.app).put("/v1/notify").send({ states: ["stopped"], flagged: [], notify: [] }).expect(200);
      const afterSave = (await request(ctx.app).get("/v1/notify").expect(200)).body as { states: string[] };

      // Assert
      expect(read).toMatchObject({ states: ["stopped", "awaiting-review"], projects: { p: { mode: "custom", states: ["turn-ended", "awaiting-review"] }, q: { mode: "none", states: [] } } });
      expect(afterSave.states).toEqual(["stopped"]);
    });

    it("reminds a held review once, the first time another « Prêt » entry of its project waits", async () => {
      // Arrange
      heldEntry();
      await work("job-done", { kind: "functional", reason: "x" });
      const watch = ctx.watch();
      await watch.tick();
      await watch.tick();

      // Act
      entry("other", { sha: "e5f6a7b" });
      await work("job-done", undefined, { sessionId: OTHER_ID, folder: pathOf("other"), run: { commits: [{ sha: "e5f6a7b", subject: "feat(home): other" }] } });
      await watch.tick();
      await watch.tick();
      await ctx.watch().tick();
      await ctx.watch().tick();

      // Assert
      expect((await notifications()).filter((n) => n.sessionId === WORK_ID).map((n) => n.state)).toEqual(["awaiting-review"]);
    });

    it("notifies « Review attendue » again once when its entry is held again under a new commit", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await validate(file.current!.id).expect(200);
      const watch = ctx.watch();
      await watch.tick();
      await watch.tick();
      const before = (await notifications()).length;

      // Act
      heldEntry(WORKTREE, { sha: "b2c3d4e" });
      await watch.tick();
      await watch.tick();

      // Assert
      expect((await notifications()).slice(0, (await notifications()).length - before).map((n) => [n.sessionId, n.state])).toEqual([[WORK_ID, "awaiting-review"]]);
    });
  });

  describe("notifications across a landing and a restart (app FR-41)", () => {
    it("notifies a held entry's new commit once, though the entry read « landing » in between and the watch restarted", async () => {
      // Arrange
      heldEntry();
      const file = await work("job-done", { kind: "functional", reason: "x" });
      await validate(file.current!.id).expect(200);
      const watch = ctx.watch();
      await watch.tick();
      heldEntry(WORKTREE, { status: "landing" });
      await watch.tick();
      const before = (await notifications()).length;

      // Act: registered again under a new commit, read by a watch restarted, twice.
      heldEntry(WORKTREE, { sha: "b2c3d4e" });
      await ctx.restartedWatch().tick();
      const again = ctx.restartedWatch();
      await again.tick();
      await again.tick();

      // Assert
      const all = await notifications();
      expect(all.slice(0, all.length - before).map((n) => [n.sessionId, n.state])).toEqual([[WORK_ID, "awaiting-review"]]);
    });
  });

  // `session` BR-40: a child whose review waits is never archived on its consultation.
  it("keeps a consulted child whose review waits listed", async () => {
    // Arrange
    const file = await work("job-done", { kind: "plan", reason: "plan" }, { folder: root, run: { blueprint: "2026-12-10-tags" } });
    await ctx.db.insert(sessionParents).values({ sessionId: WORK_ID, parentId: PARENT_ID, how: "named", linkedAt: ctx.clock.now() });
    await request(ctx.app).put(`/v1/sessions/${WORK_ID}/consulted`).send({ runId: file.current!.id }).expect(204);

    // Act
    await ctx.watch().tick();

    // Assert
    expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
  });

  // `settings` BR-17: « Review attendue » takes the place of « Job done ».
  describe("sounds", () => {
    it("reads a « Job done » event saved before as « Review attendue », and defaults it to « Alerte »", async () => {
      // Arrange
      const before = (await request(ctx.app).get("/v1/settings").expect(200)).body.seloOps.sounds as { review: unknown };
      await createAppSettingsRepository(ctx.db).write("sounds", { waiting: { on: true, sound: "alert" }, done: { on: false, sound: "bell" }, failed: { on: true, sound: "low" }, volume: 40, quiet: false });

      // Act
      const sounds = (await request(ctx.app).get("/v1/settings").expect(200)).body.seloOps.sounds as { review: unknown; volume: number };

      // Assert
      expect(before.review).toEqual({ on: true, sound: "alert" });
      expect(sounds).toMatchObject({ review: { on: false, sound: "bell" }, volume: 40 });
    });
  });

});
