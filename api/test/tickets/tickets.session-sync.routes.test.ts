import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `ticket` BR-07, BR-15, BR-27 to BR-30, `workbench` FR-74: a ticket's status from its session, the sessions that attach
// themselves, the tickets created with their session, the moves acting on the session, « Écarts à régler ».

const HANDED = "2026-11-23T09:00:00.000Z";
const OLD = "a1111111-1111-4111-8111-111111111111";
const NEW = "b2222222-2222-4222-8222-222222222222";
const OTHER = "c3333333-3333-4333-8333-333333333333";
const DEV_ID = "d4444444-4444-4444-8444-444444444444";

describe("a ticket in sync with its session", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;
  let id: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
    id = rootKeyOf(root);
    ctx.seed.project(buildProjectFile({ root }));
    ctx.clock.set("2026-11-23T10:00:00.000Z");
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const read = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);
  const stored = () => (JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: Record<string, unknown>[] }).tickets;
  const worktree = (name: string) => `${root}/.claude/worktrees/${name}`;
  const session = (sessionId: string, { phase = "working", status = "live", folder = root, request: asked = "/selo-flow:fastlane Export", since = "2026-11-23T09:30:00.000Z" }: { phase?: string; status?: string; folder?: string; request?: string; since?: string } = {}) =>
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, status, current: buildRun({ phase: phase as "working", request: asked, since }) }));
  // A dev ticket handed to the dev agent, `sessionId` its session (null: none started yet).
  const ticket = (n: number, sessionId: string | null, extra: Record<string, unknown> = {}) => ({
    id: n, type: "dev", status: "in_progress", isStatusManual: false, title: `Export ${String(n)}`, fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
    createdAt: HANDED, handedAt: HANDED, sessionId, landed: null, researchSessionId: null,
    history: [{ at: HANDED, kind: "launched", from: "new", to: "in_progress" }, ...(sessionId === null ? [] : [{ at: HANDED, kind: "session", from: null, to: sessionId }])],
    ...extra,
  });
  const fresh = (n: number, status = "accepted") => ({ ...ticket(n, null), status, handedAt: null, history: [{ at: HANDED, kind: "created", from: null, to: status }] });
  const tickets = (...list: object[]) => write(".planning/tickets.json", JSON.stringify({ next: list.length + 1, tickets: list }));
  const entry = (name: string, readyAt = "2026-11-23T09:30:00.000Z") =>
    write(`.git/selo/landings/${name}.json`, JSON.stringify({ worktree: name, path: worktree(name), branch: name, baseBranch: "main", sha: "bbbbbbb2", subject: "feat(home): export", changelog: "- Ajouté — Export.", readyAt, status: "ready" }));
  const move = (n: number, body: object) => request(ctx.app).post(`/v1/projects/${id}/tickets/${String(n)}/move`).send(body);
  const cliOn = () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

  describe("status and stall from its session (BR-07, BR-15)", () => {
    it("stalls once its listed session is « Job done » or « Arrêtée » with nothing to land, never while it works, waits or its work waits", async () => {
      // Arrange
      session("s-1", { phase: "job-done" });
      session("s-2", { phase: "stopped" });
      session("s-3", { phase: "working" });
      session("s-4", { phase: "awaiting-answer" });
      session("s-5", { phase: "turn-ended" });
      session("s-6", { phase: "job-done", folder: worktree("six") });
      entry("six");
      tickets(...["s-1", "s-2", "s-3", "s-4", "s-5", "s-6"].map((s, i) => ticket(i + 1, s)));

      // Act
      const { tickets: read_ } = await read();

      // Assert
      expect(read_.map((t) => [t.id, t.status, t.stall])).toEqual([
        [1, "building", "session_ended"],
        [2, "building", "session_ended"],
        [3, "building", null],
        [4, "building", null],
        [5, "building", null],
        [6, "review", null],
      ]);
    });
  });

  describe("sessions attached (BR-27, #259)", () => {
    it("attaches a dev session citing « #n » once the ticket's recorded session is gone, its history saying why", async () => {
      // Arrange
      ctx.clock.set("2026-11-23T11:00:00.000Z");
      session(NEW, { request: "/selo-flow:fastlane Corrige #1 --worktree" });
      tickets(ticket(1, OLD));

      // Act
      const res = await read();

      // Assert
      expect(res.tickets[0]).toMatchObject({ sessionId: NEW, status: "building", stall: null });
      expect(res.tickets[0]?.history.at(-1)).toMatchObject({ kind: "session", from: null, to: NEW, reason: "cite" });
      expect(res.gaps).toEqual([]);
    });

    it("never attaches by itself a session that only cites a ticket whose work is committed or waits for its merge, a gap instead; one of its worktree still attaches", async () => {
      // Arrange: #1's session committed, #2's work waits, #3's committed in the worktree its next session goes on in.
      const done = (sessionId: string, folder: string, sha: string | null) =>
        ctx.seed.session(buildSessionFile({ sessionId, root: folder, status: "ended", current: buildRun({ phase: "job-done", since: "2026-11-23T09:10:00.000Z", ...(sha === null ? {} : { commits: [{ sha, subject: "feat(home): export" }] }) }) }));
      done("s-1", worktree("one"), "aaaaaaa1");
      done("s-2", worktree("two"), null);
      done("s-3", worktree("three"), "ccccccc3");
      entry("two");
      session("n-1", { request: "/selo-flow:fastlane Comme #1" });
      session("n-2", { request: "/selo-flow:fastlane Comme #2" });
      session("n-3", { request: "/selo-flow:fastlane Corrige #3", folder: worktree("three") });
      tickets(ticket(1, "s-1"), ticket(2, "s-2"), ticket(3, "s-3"));

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => t.sessionId)).toEqual(["s-1", "s-2", "n-3"]);
      expect(res.gaps.filter((g) => g.kind === "attach").map((g) => [g.ticketId, g.sessionId])).toEqual([[1, "n-1"], [2, "n-2"]]);
    });

    it("attaches on the watch's tick with the board shut", async () => {
      // Arrange
      session(NEW, { request: "/selo-flow:pilot #1 Export" });
      tickets(fresh(1));

      // Act
      await ctx.watch().tick();

      // Assert
      expect(stored()[0]).toMatchObject({ sessionId: NEW, status: "in_progress", handedAt: ctx.clock.now().toISOString() });
    });

    it("lists the citing session as a gap while the recorded one still works, then « Non » never offers it again", async () => {
      // Arrange
      session(OLD, { phase: "working" });
      session(NEW, { request: "/selo-flow:fastlane Corrige #1" });
      tickets(ticket(1, OLD));

      // Act
      const before = await read();
      const refused = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/attach`).send({ sessionId: NEW, isAccepted: false });
      const after = await read();
      const again = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/attach`).send({ sessionId: NEW, isAccepted: true });

      // Assert
      expect(before.tickets[0]?.sessionId).toBe(OLD);
      expect(before.gaps).toEqual([{ ticketId: 1, kind: "attach", stall: null, sessionId: NEW, fixes: ["attach", "refuse"] }]);
      expect(refused.status).toBe(200);
      expect(after.gaps).toEqual([]);
      expect([again.status, again.body.code]).toEqual([409, "not_a_candidate"]);
    });

    it("attaches a waiting session on « Rattacher »", async () => {
      // Arrange
      session(OLD, { phase: "working" });
      session(NEW, { request: "/selo-flow:fastlane Corrige #1" });
      tickets(ticket(1, OLD));

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${id}/tickets/1/attach`).send({ sessionId: NEW, isAccepted: true });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ sessionId: NEW, status: "building" });
      expect((await read()).gaps).toEqual([]);
    });

    it("never attaches a plain question, another ticket's session, nor to a « Livré » or « Archivé » ticket", async () => {
      // Arrange
      session("s-question", { request: "Pourquoi #1 bloque ?" });
      session(OTHER, { request: "/selo-flow:fastlane #1 et #2" });
      session(NEW, { request: "/selo-flow:fastlane #3 #4" });
      tickets(fresh(1), ticket(2, OTHER), { ...fresh(3), status: "done", isStatusManual: true, deliveredAt: HANDED }, { ...fresh(4), status: "archived" });

      // Act
      const res = await read();

      // Assert
      expect(stored().map((t) => t.sessionId)).toEqual([null, OTHER, null, null]);
      expect(res.gaps).toEqual([]);
    });

    it("attaches none of the tickets a session cites when it is the candidate of several, a gap on each", async () => {
      // Arrange
      session(NEW, { request: "/selo-flow:fastlane #1 et #2" });
      tickets(fresh(1), fresh(2));

      // Act
      const res = await read();

      // Assert
      expect(stored().map((t) => t.sessionId)).toEqual([null, null]);
      expect(res.gaps).toEqual([1, 2].map((n) => ({ ticketId: n, kind: "attach", stall: null, sessionId: NEW, fixes: ["attach", "refuse"] })));
    });

    it("waits 10 minutes for a recorded session not listed yet before attaching another one", async () => {
      // Arrange: #1's session recorded at 09:55, not in the export yet.
      const recorded = "2026-11-23T09:55:00.000Z";
      session(NEW, { request: "/selo-flow:fastlane Corrige #1" });
      tickets({ ...ticket(1, OLD), handedAt: recorded, history: [{ at: recorded, kind: "launched", from: "new", to: "in_progress" }, { at: recorded, kind: "session", from: null, to: OLD }] });

      // Act
      const before = await read();
      ctx.clock.set("2026-11-23T10:06:00.000Z");
      const after = await read();

      // Assert
      expect(before.tickets[0]?.sessionId).toBe(OLD);
      expect(before.gaps.map((g) => [g.kind, g.sessionId])).toEqual([["attach", NEW]]);
      expect(after.tickets[0]?.sessionId).toBe(NEW);
    });

    it("never attaches a session older than the ticket by the « #n » it cites", async () => {
      // Arrange: the session cites a pull request #1 before the ticket #1 existed.
      session(NEW, { request: "/selo-flow:fastlane Relis la PR #1", since: "2026-11-23T08:00:00.000Z" });
      tickets(fresh(1));

      // Act
      const res = await read();

      // Assert
      expect(stored()[0]?.sessionId).toBeNull();
      expect(res.gaps).toEqual([]);
    });

    it("finds the session of a ticket handed on to another project there, never attaching over it while it works (BR-19)", async () => {
      // Arrange: #1 of « origin » handed on to this project, its session working here; a session of « origin » cites it.
      const origin = ctx.code.repo("selo-ops").replace(/\\/g, "/");
      ctx.seed.project(buildProjectFile({ root: origin, manifest: { name: "selo-ops" } }));
      mkdirSync(join(origin, ".planning"), { recursive: true });
      writeFileSync(join(origin, ".planning/tickets.json"), JSON.stringify({ next: 2, tickets: [{ ...ticket(1, OLD), workProjectId: id }] }));
      session(OLD, { phase: "working" });
      session(NEW, { folder: origin, request: "/selo-flow:fastlane Corrige #1" });

      // Act
      const res = ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${rootKeyOf(origin)}/tickets`).expect(200)).body);

      // Assert
      expect(res.tickets[0]).toMatchObject({ sessionId: OLD, stall: null });
      expect(res.gaps.map((g) => [g.kind, g.sessionId])).toEqual([["attach", NEW]]);
    });

    it("attaches a later session of the ticket's worktree, a resume, and its landing entry then moves the ticket", async () => {
      // Arrange
      session(OLD, { phase: "job-done", status: "ended", folder: worktree("export"), since: "2026-11-23T09:00:00.000Z" });
      session(NEW, { folder: worktree("export"), request: "Continue", since: "2026-11-23T09:20:00.000Z" });
      tickets(ticket(1, OLD));
      const attached = await read();
      write(".git/selo/landings/export.json", JSON.stringify({ worktree: "export", path: worktree("export"), branch: "export", baseBranch: "main", sha: "bbbbbbb2", subject: "feat(home): export", changelog: "- Ajouté — Export.", readyAt: "2026-11-23T09:50:00.000Z", status: "ready", sessionId: NEW }));

      // Act
      const res = await read();

      // Assert
      expect(attached.tickets[0]?.history.at(-1)).toMatchObject({ kind: "session", to: NEW, reason: "resume" });
      expect(res.tickets[0]).toMatchObject({ sessionId: NEW, status: "review", landingWorktree: "export" });
    });
  });

  describe("« Livré » by hand before BR-29 (BR-30)", () => {
    it("lists a ticket « Livré » with neither landing nor delivery, « Déjà livré » marking it, « Rouvrir » putting it back in « Accepté », not launched", async () => {
      // Arrange
      tickets(
        { ...ticket(1, OLD), status: "done", isStatusManual: true, landed: { sha: "abc1234", at: HANDED } },
        { ...ticket(2, OLD), status: "done", isStatusManual: true },
        { ...ticket(3, OLD), status: "done", isStatusManual: true },
      );

      // Act
      const before = await read();
      const delivered = await move(2, { status: "done", action: "deliver" });
      const reopened = await move(3, { status: "accepted" });
      const after = await read();

      // Assert
      expect(before.tickets.map((t) => t.status)).toEqual(["done", "done", "done"]);
      expect(before.gaps).toEqual([2, 3].map((n) => ({ ticketId: n, kind: "undelivered", stall: null, sessionId: null, fixes: ["deliver", "reopen"] })));
      expect(delivered.status).toBe(200);
      expect(delivered.body).toMatchObject({ status: "done", deliveredAt: ctx.clock.now().toISOString() });
      expect(reopened.body).toMatchObject({ status: "accepted", handedAt: null, sessionId: null });
      expect(after.gaps).toEqual([]);
    });
  });

  describe("moves acting on the session (BR-29, BR-23)", () => {
    it("moves a ticket no session is attached to at once between « À trier », « Accepté » and « Archivé », and asks first for « Cadrage », « Construction » or « Mergé », « Review » and the retired statuses refused", async () => {
      // Arrange
      tickets(fresh(1, "new"));

      // Act
      const accepted = await move(1, { status: "accepted" });
      const replayed = await move(1, { status: "accepted" });
      const running = await move(1, { status: "building" });
      const framing = await move(1, { status: "framing" });
      const review = await move(1, { status: "review" });
      const ready = await move(1, { status: "ready" });
      const inProgress = await move(1, { status: "in_progress" });
      const delivered = await move(1, { status: "done", action: "deliver" });

      // Assert
      expect(accepted.body).toMatchObject({ status: "accepted", isStatusManual: true });
      expect(replayed.body.history).toEqual(accepted.body.history);
      expect([running.status, running.body.code]).toEqual([409, "move_needs_choice"]);
      expect([framing.status, framing.body.code]).toEqual([409, "move_needs_choice"]);
      expect([review.status, review.body.code]).toEqual([409, "step_follows_session"]);
      expect([ready.status, ready.body.code]).toEqual([409, "status_retired"]);
      expect([inProgress.status, inProgress.body.code]).toEqual([409, "status_retired"]);
      expect(delivered.body).toMatchObject({ status: "done", deliveredAt: ctx.clock.now().toISOString() });
      expect(delivered.body.history.at(-1)).toMatchObject({ kind: "status", from: "accepted", to: "done", reason: "delivered" });
    });

    it("launches a ticket no session is attached to on « Cadrage » or « Construction », its work starting in « Cadrage »", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
      tickets(fresh(1));

      // Act
      const res = await move(1, { status: "building", action: "launch" });

      // Assert
      expect(res.body).toMatchObject({ status: "framing", passage: 1, handedAt: ctx.clock.now().toISOString() });
    });

    it("refuses a move of an attached ticket without its action, then stops its session and clears its hand-off on « Arrêter la session et remettre »", async () => {
      // Arrange
      await cliOn();
      tickets(fresh(1));
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);
      session(LAUNCHED_SESSION_ID, { phase: "working" });

      // Act
      const asked = await move(1, { status: "accepted" });
      const review = await move(1, { status: "review" });
      const framing = await move(1, { status: "framing" });
      const stopped = await move(1, { status: "accepted", action: "stop" });

      // Assert
      expect([asked.status, asked.body.code]).toEqual([409, "move_needs_choice"]);
      expect([review.status, review.body.code]).toEqual([409, "step_follows_session"]);
      expect([framing.status, framing.body.code]).toEqual([409, "step_follows_session"]);
      expect(stopped.status).toBe(200);
      expect(ctx.stops).toEqual(["bg-1234"]);
      expect(stopped.body).toMatchObject({ status: "accepted", isStatusManual: true, handedAt: null, sessionId: null });
      expect(stopped.body.history.at(-1)).toMatchObject({ kind: "status", from: "building", to: "accepted", reason: "stopped" });
      expect(stopped.body.history.some((h: { kind: string; to: string }) => h.kind === "session" && h.to === LAUNCHED_SESSION_ID)).toBe(true);
    });

    it("refuses to put back a ticket whose work waits in the merge queue, its session left running", async () => {
      // Arrange
      session(OLD, { phase: "job-done", folder: worktree("export") });
      entry("export");
      tickets(ticket(1, OLD));

      // Act
      const res = await move(1, { status: "accepted", action: "stop" });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "ready_follows_queue"]);
      expect(ctx.stops).toEqual([]);
      expect(stored()[0]).toMatchObject({ sessionId: OLD, handedAt: HANDED });
    });

    it("refuses by hand a status its stored one equals but the ticket does not read", async () => {
      // Arrange: #1 stored « Accepté », launched since, reads « En cours ».
      session(OLD, { phase: "working" });
      tickets({ ...ticket(1, OLD), status: "accepted" });

      // Act
      const res = await request(ctx.app).patch(`/v1/projects/${id}/tickets/1`).send({ status: "accepted" });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "move_needs_choice"]);
    });

    it("archives an attached ticket by stopping its session, marks one delivered by « Arrêter et marquer livré », and keeps one whose working session cannot be stopped", async () => {
      // Arrange: #3's session works outside Selo Ops' reach.
      session(OLD, { phase: "job-done" });
      session(OTHER, { phase: "working" });
      tickets(ticket(1, OLD), ticket(2, null), ticket(3, OTHER));

      // Act
      const archived = await move(1, { status: "archived", action: "stop" });
      const delivered = await move(2, { status: "done", action: "deliver" });
      const unstoppable = await move(3, { status: "archived", action: "stop" });

      // Assert
      expect(archived.body).toMatchObject({ status: "archived", sessionId: null });
      expect([unstoppable.status, unstoppable.body.code]).toEqual([409, "not_stoppable"]);
      expect(stored()[2]).toMatchObject({ status: "in_progress", sessionId: OTHER });
      expect(delivered.body).toMatchObject({ status: "done", deliveredAt: ctx.clock.now().toISOString() });
    });

    it("relaunches a stalled ticket on « Construction », and refuses it while its session works", async () => {
      // Arrange
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });
      session(OLD, { phase: "working" });
      session(OTHER, { phase: "job-done" });
      tickets(ticket(1, OLD), ticket(2, OTHER));

      // Act
      const working = await move(1, { status: "building", action: "relaunch" });
      const relaunched = await move(2, { status: "building", action: "relaunch" });

      // Assert
      expect([working.status, working.body.code]).toEqual([409, "move_refused"]);
      expect(relaunched.body).toMatchObject({ status: "framing", sessionId: null, handedAt: ctx.clock.now().toISOString() });
    });
  });

  describe("« Reprendre la session » (BR-30)", () => {
    it("sends its session the resume prompt while it takes a reply, and refuses it once the session is gone", async () => {
      // Arrange: #1's session « Job done » in the project's checkout; #2's gone from the export.
      await cliOn();
      session(OLD, { phase: "job-done" });
      await createSessionLinkRepository(ctx.db).saveMany([{ sessionId: OLD, origin: "cli", jobId: "8a34d51d", bridgeSessionId: null, desktopSessionId: null }]);
      tickets(ticket(1, OLD), ticket(2, OTHER));

      // Act
      const { gaps } = await read();
      const resumed = await move(1, { status: "building", action: "resume" });
      const gone = await move(2, { status: "building", action: "resume" });

      // Assert
      expect(gaps.map((g) => [g.ticketId, g.fixes])).toEqual([[1, ["resume", "deliver"]], [2, ["relaunch", "deliver"]]]);
      expect(resumed.status).toBe(200);
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([OLD]);
      expect(ctx.resumes[0]?.prompt).toContain("ticket #1");
      expect([gone.status, gone.body.code]).toEqual([409, "not_resumable"]);
    });
  });

  describe("a ticket for every development (BR-28)", () => {
    const launch = (body: object) => request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, title: "Export du journal", isAutoMode: true, ...body });

    it("records an « Action suivante » of a ticket's session on that ticket, creating none", async () => {
      // Arrange
      await cliOn();
      tickets(fresh(1));
      await request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Export", title: "Export", isAutoMode: true, ticketId: 1 }).expect(201);

      // Act
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-next", sessionId: NEW }));
      await launch({ command: "/selo-flow:build .planning/blueprints/export.md", source: { sessionId: LAUNCHED_SESSION_ID, runId: "run-1" } }).expect(201);

      // Assert
      const all = stored();
      expect(all.map((t) => [t.id, t.sessionId])).toEqual([[1, NEW]]);
      expect((all[0]?.history as { kind: string; to: string; reason?: string }[]).at(-1)).toMatchObject({ kind: "session", to: NEW, reason: "next" });
    });

    it("gives a development the launch puts under the project's dev agent its own ticket", async () => {
      // Arrange
      await cliOn();
      await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: DEV_ID, predecessors: [] } } });

      // Act
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-free", sessionId: NEW }));
      await launch({ command: "/selo-flow:fastlane Export" }).expect(201);

      // Assert
      expect(stored().map((t) => [t.id, t.sessionId])).toEqual([[1, NEW]]);
    });

    it("creates none for a landing, though it runs a selo lane", async () => {
      // Arrange
      await cliOn();
      mkdirSync(join(root, ".git", "worktrees", "export"), { recursive: true });
      writeFileSync(join(root, ".git", "worktrees", "export", "gitdir"), `${worktree("export")}/.git\n`);
      ctx.seed.project(buildProjectFile({ root: worktree("export"), repo: `${root}/.git`, branch: "export", baseBranch: "main", aheadCount: 1 }));
      entry("export");

      // Act
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-land", sessionId: NEW }));
      const res = await request(ctx.app).post(`/v1/projects/${id}/landings/export/launch`);

      // Assert
      expect(res.status).toBe(201);
      expect(existsSync(join(root, ".planning/tickets.json")) ? stored() : []).toEqual([]);
    });

    it("creates one « Dev · En cours » ticket per lane or orchestrator launched with none, its session recorded", async () => {
      // Arrange
      await cliOn();
      const commands = ["/selo-flow:fastlane Export", "/selo-flow:blueprint Export", "/selo-flow:build .planning/blueprints/x.md", "/selo-flow:pilot Export"];

      // Act
      for (const [i, command] of commands.entries()) {
        ctx.answerLaunch(() => Promise.resolve({ id: `bg-${String(i)}`, sessionId: `s-${String(i)}` }));
        await launch({ command }).expect(201);
      }
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-o", sessionId: "s-o" }));
      await launch({ command: "Orchestre l'export", isOrchestrator: true }).expect(201);

      // Assert
      const all = stored();
      expect(all.map((t) => [t.id, t.type, t.status, t.intake, t.sessionId])).toEqual([...[0, 1, 2, 3].map((i) => [i + 1, "dev", "in_progress", "session", `s-${String(i)}`]), [5, "dev", "in_progress", "session", "s-o"]]);
      expect(all[0]).toMatchObject({ title: "Export du journal", fields: { description: "/selo-flow:fastlane Export" } });
      expect((all[0]?.history as { kind: string; reason?: string }[]).at(-1)).toMatchObject({ kind: "session", reason: "created" });
    });

    it("creates none for a ticket's launch, an orchestrator's child, a plain question, a launch with no session id or a recette", async () => {
      // Arrange
      await cliOn();
      tickets(fresh(1));
      await request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`).send({ mode: "orchestrator" }).expect(200);

      // Act
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-c", sessionId: NEW }));
      await launch({ command: "/selo-flow:fastlane Export", parentSessionId: LAUNCHED_SESSION_ID }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-q", sessionId: OTHER }));
      await launch({ command: "Pourquoi le build casse ?" }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-n", sessionId: null }));
      await launch({ command: "/selo-flow:fastlane Export" }).expect(201);
      ctx.answerLaunch(() => Promise.resolve({ id: "bg-r", sessionId: "s-recette" }));
      await request(ctx.app).post(`/v1/projects/${id}/qa-runs`).send({ mode: "free" }).expect(201);

      // Assert
      expect(stored().map((t) => t.id)).toEqual([1]);
    });
  });
});
