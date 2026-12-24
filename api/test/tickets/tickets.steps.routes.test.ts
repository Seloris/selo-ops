import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import { sessionSteps } from "../../src/features/tickets/tickets.table.js";
import { buildExportBlueprint, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext, initRepository } from "../setup.js";

// `session` BR-91, BR-92, `ticket` BR-07, BR-25, BR-29: a work's four steps read from its session, the same on its ticket;
// a session that works again after « Review » back in « Construction », its passages counted; a correction from « Review ».

const HANDED = "2026-11-23T09:00:00.000Z";
const DEV = "a1111111-1111-4111-8111-111111111111";
const NEXT = "b2222222-2222-4222-8222-222222222222";
const ORCH = "7a1c3e5b-2d4f-4a68-9b0c-1e3f5a7c9d21";

describe("a work's steps from its session", () => {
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
    ctx.clock.set("2026-11-23T10:00:00.000Z");
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const read = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body);
  const worktree = (name: string) => `${root}/.claude/worktrees/${name}`;
  type RunOverrides = Parameters<typeof buildRun>[0];
  const session = (sessionId: string, run: RunOverrides = {}, { folder = worktree("export"), status = "live" }: { folder?: string; status?: string } = {}) =>
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, status, current: buildRun({ id: `run-${sessionId}`, phase: "working", since: "2026-11-23T09:30:00.000Z", ...run }) }));
  const ticket = (n: number, sessionId: string | null, extra: Record<string, unknown> = {}) => ({
    id: n, type: "dev", status: "in_progress", isStatusManual: false, title: `Export ${String(n)}`, fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
    createdAt: HANDED, handedAt: HANDED, sessionId, landed: null, researchSessionId: null,
    history: [{ at: HANDED, kind: "launched", from: "new", to: "in_progress" }, ...(sessionId === null ? [] : [{ at: HANDED, kind: "session", from: null, to: sessionId }])],
    ...extra,
  });
  const tickets = (...list: object[]) => write(".planning/tickets.json", JSON.stringify({ next: list.length + 1, tickets: list }));
  const entry = (name: string, { readyAt = "2026-11-23T09:50:00.000Z", status = "ready", sessionId, review }: { readyAt?: string; status?: string; sessionId?: string; review?: unknown } = {}) =>
    write(`.git/selo/landings/${name}.json`, JSON.stringify({ worktree: name, path: worktree(name), branch: name, baseBranch: "main", sha: "bbbbbbb2", subject: "feat(home): export", changelog: "- Ajouté — Export.", readyAt, status, ...(sessionId === undefined ? {} : { sessionId }), ...(review === undefined ? {} : { review }) }));
  const move = (n: number, body: object) => request(ctx.app).post(`/v1/projects/${id}/tickets/${String(n)}/move`).send(body);
  const cliOn = () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
  // A session « Job done » that takes a reply (`session` BR-28): CLI mode on, its job id known.
  const replyable = async (sessionId: string) => {
    await cliOn();
    await createSessionLinkRepository(ctx.db).saveMany([{ sessionId, origin: "cli", jobId: `job-${sessionId.slice(0, 4)}`, bridgeSessionId: null, desktopSessionId: null }]);
  };

  describe("each step from its session's run (BR-91)", () => {
    it("reads « Cadrage » while a blueprint lane, a pilot before its lane or a grill frames it, « Construction » once its blueprint is committed, for a fastlane, a build or a free session", async () => {
      // Arrange
      ctx.seed.project(
        buildProjectFile({
          root: worktree("export"),
          blueprints: [buildExportBlueprint({ name: "2026-11-23-draft", state: "draft" }), buildExportBlueprint({ name: "2026-11-23-ready", state: "ready" })],
        }),
      );
      ctx.seed.project(buildProjectFile({ root }));
      session("s-1", { flow: "blueprint", skill: "blueprint", blueprint: null });
      session("s-2", { flow: "blueprint", skill: "blueprint", blueprint: "2026-11-23-draft" });
      session("s-3", { flow: "blueprint", skill: "blueprint", blueprint: "2026-11-23-ready" });
      session("s-4", { flow: "pilot", skill: "pilot" });
      session("s-5", { flow: "pilot", skill: "fastlane" });
      session("s-6", { flow: "fastlane", skill: "grill" });
      session("s-7", { flow: "fastlane", skill: "fastlane" });
      session("s-8", { flow: "blueprint", skill: "build", blueprint: "2026-11-23-ready" });
      session("s-9", { flow: "free", skill: null });
      tickets(...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ticket(n, `s-${String(n)}`)), ticket(10, null));

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => [t.id, t.status, t.passage])).toEqual([
        [1, "framing", 1],
        [2, "framing", 1],
        [3, "building", 1],
        [4, "framing", 1],
        [5, "building", 1],
        [6, "framing", 1],
        [7, "building", 1],
        [8, "building", 1],
        [9, "building", 1],
        [10, "framing", 1],
      ]);
    });

    // BR-91, BR-93: a plan's review keeps its work in « Cadrage » until validated.
    it("reads « Cadrage » while a plan's review waits, its blueprint committed, and « Construction » once validated", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root: worktree("export"), blueprints: [buildExportBlueprint({ name: "2026-11-23-ready", state: "ready" })] }));
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "pilot", skill: "blueprint", blueprint: "2026-11-23-ready", review: { kind: "plan", reason: "plan à relire" } });
      session(NEXT, { phase: "job-done", flow: "pilot", skill: "blueprint", blueprint: "2026-11-23-ready" });
      tickets(ticket(1, DEV), ticket(2, NEXT));

      // Act
      const [plan, built] = (await read()).tickets;

      // Assert
      expect(plan).toMatchObject({ status: "framing", review: { kind: "plan", reason: "plan à relire" } });
      expect(built).toMatchObject({ status: "building", review: null });
    });

    it("never goes back from « Construction » to « Cadrage », a mockup run later included", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { flow: "pilot", skill: "fastlane" });
      tickets(ticket(1, DEV));
      const building = await read();
      session(DEV, { flow: "pilot", skill: "mockup" });

      // Act
      const after = await read();

      // Assert
      expect([building.tickets[0]?.status, after.tickets[0]?.status]).toEqual(["building", "building"]);
    });

    it("reads « Review » while its work's entry waits, whatever its tag, and « Mergé » once landed or, on the base branch, its job done with commits", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      for (const [n, status] of [[1, "ready"], [2, "landing"], [3, "failed"]] as const) {
        session(`s-${String(n)}`, { phase: "job-done" }, { folder: worktree(`w${String(n)}`) });
        entry(`w${String(n)}`, { status, sessionId: `s-${String(n)}` });
      }
      session("s-4", { phase: "job-done", flow: "fastlane", skill: "fastlane", commits: [{ sha: "ccccccc3", subject: "fix(home): export" }] }, { folder: root });
      session("s-5", { phase: "job-done", flow: "fastlane", skill: "fastlane" }, { folder: root });
      tickets(ticket(1, "s-1"), ticket(2, "s-2"), ticket(3, "s-3"), ticket(4, "s-4"), ticket(5, "s-5"), { ...ticket(6, "s-6"), landed: { sha: "ddddddd4", at: HANDED } });

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => [t.id, t.status, t.stall])).toEqual([
        [1, "review", null],
        [2, "review", null],
        [3, "review", null],
        [4, "done", null],
        [5, "building", "session_ended"],
        [6, "done", null],
      ]);
    });

    it("reads « Mergé » on the base branch when an earlier run of its session committed its work, its last run committing nothing (#287)", async () => {
      // Arrange: s-1 built and committed in its first run, then « go land » and « good » committed nothing; s-2 only
      // committed its blueprint, then answered a free reply.
      ctx.seed.project(buildProjectFile({ root }));
      const commits = [{ sha: "ccccccc3", subject: "feat(home): export" }];
      const runs = (sessionId: string, first: RunOverrides) => [
        buildRun({ id: `run-${sessionId}-1`, phase: "job-done", since: "2026-11-23T09:30:00.000Z", ...first }),
        buildRun({ id: `run-${sessionId}-2`, phase: "job-done", flow: "free", skill: null, since: "2026-11-23T09:40:00.000Z" }),
      ];
      const sessions: [string, RunOverrides][] = [["s-1", { flow: "pilot", skill: "build", commits }], ["s-2", { flow: "blueprint", skill: "blueprint", commits: [{ sha: "ddddddd4", subject: "docs(export): blueprint" }] }]];
      for (const [sessionId, first] of sessions) {
        const [earlier, last] = runs(sessionId, first);
        ctx.seed.session(buildSessionFile({ sessionId, root, runs: [earlier!, last!], current: buildRun({ id: `run-${sessionId}-3`, phase: "job-done", flow: "free", skill: null, since: "2026-11-23T09:50:00.000Z" }) }));
      }
      tickets(ticket(1, "s-1"), ticket(2, "s-2"));

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => [t.id, t.status, t.stall])).toEqual([
        [1, "done", null],
        [2, "building", "session_ended"],
      ]);
    });

    it("never reads « Mergé » for a worktree's work whose entry was removed from the queue, no landing commit on the base branch (`session` BR-63)", async () => {
      // Arrange: its entry waited, then was removed; its job done with commits, its worktree's work landed nowhere.
      ctx.seed.project(buildProjectFile({ root }));
      session("s-1", { phase: "job-done", commits: [{ sha: "bbbbbbb2", subject: "feat(home): export" }] }, { folder: worktree("w1") });
      entry("w1", { sessionId: "s-1" });
      tickets(ticket(1, "s-1"));
      const waiting = await read();
      rmSync(join(root, ".git/selo/landings/w1.json"));

      // Act
      const removed = await read();

      // Assert
      expect(waiting.tickets[0]?.status).toBe("review");
      expect(removed.tickets[0]?.status).not.toBe("done");
      expect(await ctx.db.select().from(sessionSteps)).not.toContainEqual(expect.objectContaining({ step: "merged" }));
    });

    it("reads « Review », never « Mergé », while the work a session of the base checkout committed on a worktree's branch waits, one recorded « Mergé » included, then « Mergé » once landed", async () => {
      // Arrange
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
      initRepository(root);
      const commit = (file: string, text: string, subject: string) => {
        write(file, text);
        git("add", "--", file);
        git("commit", "-q", "-m", subject);
        return git("rev-parse", "--short", "HEAD");
      };
      commit("a.txt", "1\n", "chore: start");
      git("checkout", "-q", "-b", "export");
      const sha = commit("b.txt", "export\n", "feat(home): export");
      git("checkout", "-q", "main");
      ctx.seed.project(buildProjectFile({ root, baseBranch: "main" }));
      session("s-1", { phase: "job-done", flow: "fastlane", skill: "fastlane", commits: [{ sha, subject: "feat(home): export" }] }, { folder: root });
      tickets(ticket(1, "s-1"));
      const status = async () => {
        ctx.clock.set(new Date(ctx.clock.now().getTime() + 30_000).toISOString());
        return (await read()).tickets[0]?.status;
      };

      // Act
      const unregistered = await status();
      await ctx.db.update(sessionSteps).set({ step: "merged" });
      write(".git/selo/landings/export.json", JSON.stringify({ worktree: "export", path: worktree("export"), branch: "export", baseBranch: "main", sha, subject: "feat(home): export", readyAt: "2026-11-23T09:50:00.000Z", status: "ready" }));
      const waiting = await status();
      rmSync(join(root, ".git/selo/landings/export.json"));
      const removed = await status();
      commit("b.txt", "export\n", "feat(home): export");
      const landed = await status();

      // Assert
      expect([unregistered, waiting, removed, landed]).toEqual(["building", "review", "building", "done"]);
    });

    it("never reads « Mergé » for a framing session that committed on the base branch, its job done (a blueprint lane)", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root, blueprints: [buildExportBlueprint({ name: "2026-11-23-ready", state: "ready" })] }));
      const commits = [{ sha: "ccccccc3", subject: "docs(export): blueprint" }];
      session("s-1", { phase: "job-done", flow: "blueprint", skill: "blueprint", blueprint: "2026-11-23-ready", commits }, { folder: root });
      session("s-2", { phase: "job-done", flow: "pilot", skill: "pilot", commits }, { folder: root });
      tickets(ticket(1, "s-1"), ticket(2, "s-2"));

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => [t.id, t.status])).toEqual([[1, "building"], [2, "framing"]]);
      expect(await ctx.db.select().from(sessionSteps)).not.toContainEqual(expect.objectContaining({ step: "merged" }));
    });

    it("archives a ticket « Mergé » by its session's step with « Archiver les mergés », and gives it no session waiting to attach", async () => {
      // Arrange: #1 committed on the base branch, its job done; a later session cites « #1 ».
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane", commits: [{ sha: "ccccccc3", subject: "fix(home): export" }] }, { folder: root });
      tickets(ticket(1, DEV));
      const merged = await read();
      ctx.seed.session(buildSessionFile({ sessionId: NEXT, root: worktree("other"), current: buildRun({ id: "run-next", phase: "working", request: "/selo-flow:fastlane #1 encore", since: "2026-11-23T09:40:00.000Z" }) }));

      // Act
      const withCandidate = await read();
      const archived = await request(ctx.app).post(`/v1/projects/${id}/tickets/archive-delivered`).expect(200);
      const after = await read();

      // Assert
      expect(merged.tickets[0]?.status).toBe("done");
      expect(withCandidate.gaps).toEqual([]);
      expect(withCandidate.tickets[0]?.sessionId).toBe(DEV);
      expect(archived.body).toEqual({ archivedCount: 1 });
      expect([after.tickets, after.archivedCount]).toEqual([[], 1]);
    });

    it("keeps its step when the export no longer gives its current run, its newest main run read in its place", async () => {
      // Arrange: its work waits, read through its current run.
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { id: "run-2", phase: "job-done", flow: "fastlane", skill: "fastlane" });
      entry("export", { sessionId: DEV });
      tickets(ticket(1, DEV));
      const review = await read();
      const runs = [buildRun({ id: "run-1", phase: "job-done", since: "2026-11-23T09:00:00.000Z" }), buildRun({ id: "run-2", phase: "job-done", flow: "fastlane", skill: "fastlane", since: "2026-11-23T09:30:00.000Z" })];
      ctx.seed.session(buildSessionFile({ sessionId: DEV, root: worktree("export"), current: null, runs }));

      // Act
      const res = await read();

      // Assert
      expect([review.tickets[0]?.status, res.tickets[0]?.status, res.tickets[0]?.passage]).toEqual(["review", "review", 1]);
    });

    it("reads a ticket stored « Prêt à merger » from its session, and « À lancer » when no session is attached", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { flow: "fastlane", skill: "fastlane" });
      tickets({ ...ticket(1, DEV), status: "ready" }, { ...ticket(2, null), status: "ready", handedAt: null, history: [] });

      // Act
      const res = await read();

      // Assert
      expect(res.tickets.map((t) => [t.id, t.status])).toEqual([[1, "building"], [2, "accepted"]]);
    });
  });

  describe("passages after « Review » (BR-92)", () => {
    it("goes back to « Construction » once its session works again, 2e then 3e passage, « Review » only for the entry registered again, kept across a restart", async () => {
      // Arrange: its work waits, its session done.
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane" });
      entry("export", { sessionId: DEV });
      tickets(ticket(1, DEV));
      const review = await read();

      // Act: a reply from Sessions live starts a new run, the old entry still waiting.
      ctx.clock.set("2026-11-23T10:10:00.000Z");
      session(DEV, { id: "run-2", phase: "working", flow: "free" });
      const second = await read();
      ctx.clock.set("2026-11-23T10:20:00.000Z");
      session(DEV, { id: "run-2", phase: "job-done", flow: "free" });
      entry("export", { sessionId: DEV, readyAt: "2026-11-23T10:15:00.000Z" });
      const reviewAgain = await read();
      ctx.clock.set("2026-11-23T10:30:00.000Z");
      session(DEV, { id: "run-3", phase: "working", flow: "free" });
      await ctx.restartedWatch().tick();
      const third = await read();

      // Assert
      expect([review.tickets[0]?.status, review.tickets[0]?.passage]).toEqual(["review", 1]);
      expect([second.tickets[0]?.status, second.tickets[0]?.passage, second.tickets[0]?.landingWorktree]).toEqual(["building", 2, "export"]);
      expect([reviewAgain.tickets[0]?.status, reviewAgain.tickets[0]?.passage]).toEqual(["review", 2]);
      expect([third.tickets[0]?.status, third.tickets[0]?.passage]).toEqual(["building", 3]);
      expect(await ctx.db.select().from(sessionSteps)).toEqual([expect.objectContaining({ sessionId: DEV, step: "building", returns: 2 })]);
    });

    it("counts a session attached in place of the one whose work reached « Review » as one more passage", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane" }, { status: "ended" });
      entry("export", { sessionId: DEV });
      tickets(ticket(1, DEV));
      await read();

      // Act: a later session of its worktree (a resume) attaches in its place.
      ctx.clock.set("2026-11-23T10:10:00.000Z");
      session(NEXT, { phase: "working", flow: "free", since: "2026-11-23T10:05:00.000Z" });
      const res = await read();

      // Assert
      expect(res.tickets[0]).toMatchObject({ sessionId: NEXT, status: "building", passage: 2 });
    });

    it("never takes a session attached in place of one that builds back to « Cadrage », its history saying « Construction »", async () => {
      // Arrange: #1's session builds, then ends.
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane" }, { status: "ended" });
      tickets(ticket(1, DEV));
      await read();

      // Act: a pilot resumes its worktree, its lane not chosen yet.
      ctx.clock.set("2026-11-23T10:10:00.000Z");
      session(NEXT, { phase: "working", flow: "pilot", skill: "pilot", since: "2026-11-23T10:05:00.000Z" });
      const res = await read();

      // Assert
      expect(res.tickets[0]).toMatchObject({ sessionId: NEXT, status: "building", passage: 1 });
      expect(res.tickets[0]?.history.filter((h) => h.kind === "status")).toEqual([]);
    });

    it("writes « Construction » in the history of a ticket a session attaches to", async () => {
      // Arrange: a ticket « À lancer » never launched, a session citing it.
      ctx.seed.project(buildProjectFile({ root }));
      tickets({ ...ticket(1, null), status: "accepted", handedAt: null, history: [] });
      session(NEXT, { phase: "working", flow: "fastlane", skill: "fastlane", request: "/selo-flow:fastlane #1 export" }, { folder: worktree("other") });

      // Act
      const res = await read();

      // Assert
      expect(res.tickets[0]?.history.map((h) => [h.kind, h.from, h.to])).toEqual([["status", "accepted", "building"], ["session", null, NEXT]]);
    });
  });

  describe("a correction from « Review » (BR-29, BR-92)", () => {
    it("sends the text to its session as a reply, back in « Construction » at once, then answers a replay with the ticket as it is", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane" });
      await replyable(DEV);
      entry("export", { sessionId: DEV });
      tickets(ticket(1, DEV));
      await read();

      // Act
      const asked = await move(1, { status: "building" });
      const sent = await move(1, { status: "building", action: "correct", text: "Le bouton Export doit aussi exporter le CSV." });
      const replayed = await move(1, { status: "building", action: "correct", text: "Encore" });

      // Assert
      expect([asked.status, asked.body.code]).toEqual([409, "move_needs_choice"]);
      expect(sent.status).toBe(200);
      expect(sent.body).toMatchObject({ status: "building", passage: 2, landingWorktree: "export" });
      expect(sent.body.history.at(-1)).toMatchObject({ kind: "status", from: "review", to: "building", reason: "corrected" });
      expect(ctx.resumes.map((r) => [r.sessionId, r.prompt])).toEqual([[DEV, "Le bouton Export doit aussi exporter le CSV."]]);
      expect(replayed.status).toBe(200);
      expect(replayed.body).toMatchObject({ status: "building", passage: 2 });
      expect(ctx.resumes).toHaveLength(1);
    });

    // `ticket` BR-29, `session` BR-94, `workbench` FR-76.
    it("sends a correction while its review waits as the review's corrections, the text alone, the ticket showing its review held", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "pilot", skill: "fastlane", review: { kind: "functional", reason: "2 choix pris sans toi" } });
      await replyable(DEV);
      entry("export", { sessionId: DEV, review: { kind: "functional", reason: "2 choix pris sans toi", points: ["Un choix"] } });
      tickets(ticket(1, DEV));
      const before = (await read()).tickets[0];

      // Act
      const sent = await move(1, { status: "building", action: "correct", text: "Garder le CSV" });

      // Assert
      expect(before).toMatchObject({ status: "review", review: { kind: "functional", reason: "2 choix pris sans toi" }, isHeld: true });
      expect(sent.status).toBe(200);
      expect(ctx.resumes.map((r) => r.prompt)).toEqual(["/selo-flow:pilot fix Garder le CSV --review --worktree export --questions none"]);
    });

    it("keeps the working blue of « Review » when no review holds its work: no review, not held", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "job-done", flow: "fastlane", skill: "fastlane", review: { kind: "none", reason: "rien de risqué" } });
      entry("export", { sessionId: DEV, review: { kind: "none", reason: "rien de risqué", points: [] } });
      tickets(ticket(1, DEV));

      // Act
      const [read1] = (await read()).tickets;

      // Assert
      expect(read1).toMatchObject({ status: "review", review: null, isHeld: false });
    });

    it("refuses a correction while its session takes no reply, and one of a ticket not in « Review »", async () => {
      // Arrange: « Lancer les sessions en CLI » off, so that #1's session takes no reply; #2 is building.
      ctx.seed.project(buildProjectFile({ root }));
      session(DEV, { phase: "working", flow: "fastlane", skill: "fastlane" });
      entry("export", { sessionId: DEV });
      session(NEXT, { phase: "working", flow: "fastlane", skill: "fastlane" }, { folder: worktree("other") });
      tickets(ticket(1, DEV), ticket(2, NEXT));
      const before = await read();

      // Act
      const noReply = await move(1, { status: "building", action: "correct", text: "Corrige" });
      const notReview = await move(2, { status: "framing", action: "correct", text: "Corrige" });

      // Assert
      expect(before.tickets.map((t) => t.status)).toEqual(["review", "building"]);
      expect([noReply.status, noReply.body.code]).toEqual([409, "not_resumable"]);
      expect([notReview.status, notReview.body.code]).toEqual([409, "move_refused"]);
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("an orchestrator's ticket by its children (BR-25)", () => {
    it("reads « Cadrage » until its first child starts, « Construction » while a child works, « Review » once its work waits and none works", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(ORCH, { phase: "turn-ended" }, { folder: root });
      const orchestrated = (children: string[]) =>
        tickets({
          ...ticket(1, ORCH, { launchMode: "orchestrator" }),
          history: [{ at: HANDED, kind: "launched", from: "new", to: "in_progress", mode: "orchestrator" }, ...children.map((c) => ({ at: HANDED, kind: "session", from: ORCH, to: c }))],
        });
      orchestrated([]);
      const framing = await read();
      orchestrated(["c-a"]);
      session("c-a", { phase: "working" });
      entry("export", { sessionId: "c-a" });
      const building = await read();
      session("c-a", { phase: "job-done" });

      // Act
      const review = await read();

      // Assert
      expect([framing, building, review].map((r) => [r.tickets[0]?.status, r.tickets[0]?.passage])).toEqual([["framing", 1], ["building", 1], ["review", 1]]);
    });

    it("refuses its move from « Review » to « Construction » as one its step decides, no correction asked", async () => {
      // Arrange
      ctx.seed.project(buildProjectFile({ root }));
      session(ORCH, { phase: "turn-ended" }, { folder: root });
      session("c-a", { phase: "job-done" });
      entry("export", { sessionId: "c-a" });
      tickets({ ...ticket(1, ORCH, { launchMode: "orchestrator" }), history: [{ at: HANDED, kind: "launched", from: "new", to: "in_progress", mode: "orchestrator" }, { at: HANDED, kind: "session", from: ORCH, to: "c-a" }] });
      const before = await read();

      // Act
      const res = await move(1, { status: "building" });

      // Assert
      expect(before.tickets[0]?.status).toBe("review");
      expect([res.status, res.body.code]).toEqual([409, "step_follows_session"]);
    });
  });
});
