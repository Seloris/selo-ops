import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectTestBranches } from "../../src/features/projects/projects.table.js";
import { sessionLandings, sessionTestChoices } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { ticketsResponseSchema } from "../../src/features/tickets/tickets.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `ticket` BR-31: whether a work goes through its project's « File de test », its ticket and its session sharing one choice.

const WORKTREE = "export";
const DEV = "s-dev";
const ORCH = "7a1c3e5b-2d4f-4a68-9b0c-1e3f5a7c9d21";
const HANDED = "2026-11-23T09:00:00.000Z";

describe("a work's choice to be tested or not", () => {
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
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    setQueue(true);
    // The worktree's folder and git's record of it.
    write(`.claude/worktrees/${WORKTREE}/.git`, `gitdir: ${root}/.git/worktrees/${WORKTREE}\n`);
    write(`.git/worktrees/${WORKTREE}/gitdir`, `${path()}/.git\n`);
  });

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const setQueue = (isOn: boolean) => write(".claude/settings.local.json", JSON.stringify({ env: isOn ? { SELO_TEST_QUEUE: "on" } : {} }));
  const path = () => `${root}/.claude/worktrees/${WORKTREE}`;
  const session = (sessionId: string, folder = path(), phase: "working" | "job-done" = "working", sha?: string) =>
    ctx.seed.session(buildSessionFile({ sessionId, root: folder, repo: `${root}/.git`, writtenAt: "2026-11-23T09:59:00.000Z", current: buildRun({ phase, request: "Exporte", ...(sha === undefined ? {} : { commits: [{ sha, subject: "feat(home): export" }] }) }) }));
  const doc = (extra: object = {}) =>
    write(".planning/tickets.json", JSON.stringify({ next: 2, tickets: [{
      id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Export", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null,
      createdAt: HANDED, handedAt: HANDED, sessionId: DEV, landed: null, researchSessionId: null,
      history: [{ at: HANDED, kind: "launched", from: "new", to: "framing" }, { at: HANDED, kind: "session", from: null, to: DEV }], ...extra,
    }] }));
  const entry = (status = "ready") =>
    write(`.git/selo/landings/${WORKTREE}.json`, JSON.stringify({ worktree: WORKTREE, path: path(), branch: "worktree-export", baseBranch: "main", sha: "aaaaaaa1", subject: "feat(home): export", changelog: null, readyAt: "2026-11-23T09:30:00.000Z", status }));
  const underTest = async (state: "testing" | "merging" = "testing") => {
    await ctx.db.insert(projectTestBranches).values({ projectId: id, branch: "worktree-export", state, since: ctx.clock.now() });
    if (state === "testing") write(".git/HEAD", "ref: refs/heads/worktree-export\n");
  };
  const ticket = async () => ticketsResponseSchema.parse((await request(ctx.app).get(`/v1/projects/${id}/tickets`).expect(200)).body).tickets[0];
  const choices = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).testChoices;
  const putTicket = (isTested: boolean) => request(ctx.app).put(`/v1/projects/${id}/tickets/1/test-choice`).send({ isTested });
  const putSession = (sessionId: string, isTested: boolean) => request(ctx.app).put(`/v1/sessions/${sessionId}/test-choice`).send({ isTested });
  const stored = () => (JSON.parse(readFileSync(join(root, ".planning/tickets.json"), "utf8")) as { tickets: { isTested?: boolean }[] }).tickets;
  const codeOf = (res: { body: unknown }) => (res.body as ProblemDetails).code;
  const launch = (sessionId: string, body: object) => {
    ctx.answerLaunch(() => Promise.resolve({ id: `bg-${sessionId}`, sessionId }));
    return request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:fastlane Export", title: "Export", isAutoMode: true, ...body }).expect(201);
  };

  it("follows the project's setting while the person chose nothing, nothing stored", async () => {
    // Arrange
    session(DEV);
    doc();

    // Act, Assert
    expect((await ticket())?.testChoice).toEqual({ isTested: true, lock: null });
    expect(await choices()).toEqual({ [DEV]: { isTested: true, lock: null } });
    expect(stored()[0]).not.toHaveProperty("isTested");
  });

  it("shows no choice while « File de test » is off, and refuses one", async () => {
    // Arrange
    setQueue(false);
    session(DEV);
    doc();

    // Act, Assert
    expect((await ticket())?.testChoice).toBeNull();
    expect(await choices()).toEqual({});
    expect(codeOf(await putTicket(false).expect(409))).toBe("no_test_choice");
    expect(codeOf(await putSession(DEV, false).expect(409))).toBe("no_test_choice");
  });

  it("changes on the session with the ticket's, and on the ticket with the session's", async () => {
    // Arrange
    session(DEV);
    doc();

    // Act
    const changed = await putTicket(false).expect(200);
    const onSession = await choices();
    await putSession(DEV, true).expect(200);

    // Assert
    expect(changed.body).toMatchObject({ id: 1, testChoice: { isTested: false, lock: null } });
    expect(onSession[DEV]).toEqual({ isTested: false, lock: null });
    expect((await ticket())?.testChoice).toEqual({ isTested: true, lock: null });
    expect(await ctx.db.select().from(sessionTestChoices)).toEqual([]);
  });

  it("keeps the choice of a session with no ticket on the session, then gives it to the ticket it attaches to", async () => {
    // Arrange
    session("s-free");

    // Act
    await putSession("s-free", false).expect(200);
    const alone = await choices();
    doc({ sessionId: "s-free", history: [{ at: HANDED, kind: "session", from: null, to: "s-free" }] });

    // Assert
    expect(alone["s-free"]?.isTested).toBe(false);
    expect(await ctx.db.select().from(sessionTestChoices)).toEqual([{ sessionId: "s-free", isTested: false }]);
    expect((await ticket())?.testChoice?.isTested).toBe(false);
  });

  it("starts an orchestrator's child with its ticket's choice, then leaves each its own", async () => {
    // Arrange
    doc({ sessionId: ORCH, launchMode: "orchestrator", isTested: false, history: [{ at: HANDED, kind: "session", from: null, to: ORCH }] });
    session(ORCH, root);

    // Act
    await launch("c-a", { parentSessionId: ORCH });
    session("c-a");
    const started = await choices();
    await putTicket(true).expect(200);
    const afterTicket = await choices();
    await putSession("c-a", true).expect(200);
    await putTicket(false).expect(200);

    // Assert
    expect(started["c-a"]?.isTested).toBe(false);
    expect(afterTicket["c-a"]?.isTested).toBe(false);
    expect((await choices())["c-a"]?.isTested).toBe(true);
    expect(await choices()).not.toHaveProperty(ORCH);
  });

  it("goes on with the child's own choice in the child's next step", async () => {
    // Arrange
    doc({ sessionId: ORCH, launchMode: "orchestrator", isTested: true, history: [{ at: HANDED, kind: "session", from: null, to: ORCH }, { at: HANDED, kind: "session", from: ORCH, to: "c-a" }] });
    session(ORCH, root);
    session("c-a");
    await putSession("c-a", false).expect(200);

    // Act
    await launch("c-b", { source: { sessionId: "c-a", runId: "run-1" } });

    // Assert
    expect(await ctx.db.select().from(sessionTestChoices).where(eq(sessionTestChoices.sessionId, "c-b"))).toEqual([{ sessionId: "c-b", isTested: false }]);
  });

  it("keeps the choice of a new session on the ticket created with it", async () => {
    // Act
    await launch("s-new", { isTested: false });

    // Assert
    expect(stored()[0]?.isTested).toBe(false);
  });

  it("keeps the choice of a new session no ticket records on the session", async () => {
    // Act
    await launch("s-free", { command: "Regarde l'export", isTested: false });

    // Assert
    expect(await ctx.db.select().from(sessionTestChoices)).toEqual([{ sessionId: "s-free", isTested: false }]);
  });

  it("keeps a launch's choice on the ticket and never sends it to the dev agent, « Sur le checkout » having none", async () => {
    // Arrange
    await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [id]: { sessionId: "dev-agent", predecessors: [] } } });
    const fresh = { status: "new", handedAt: null, sessionId: null, history: [] };
    const launchTicket = (body: object) => request(ctx.app).post(`/v1/projects/${id}/tickets/1/launch`).send(body).expect(200);

    // Act
    doc(fresh);
    const chosen = await launchTicket({ isTested: false });
    doc(fresh);
    const onCheckout = await launchTicket({ launch: { checkout: true } });

    // Assert
    expect(chosen.body).toMatchObject({ isTested: false, testChoice: { isTested: false, lock: null } });
    expect(onCheckout.body).toMatchObject({ testChoice: null });
    const [events] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "orchestratorEvents"));
    expect(JSON.stringify(events?.value)).toContain("Export");
    expect(JSON.stringify(events?.value)).not.toMatch(/isTested|file de test/i);
  });

  it("has no choice for a work done in the main checkout", async () => {
    // Arrange
    session(DEV, root, "job-done");
    doc();

    // Act, Assert
    expect((await ticket())?.testChoice).toBeNull();
    expect(await choices()).toEqual({});
  });

  it("still changes for a finished branch waiting, and is fixed while it is under test", async () => {
    // Arrange
    session(DEV, path(), "job-done", "aaaaaaa1");
    doc();
    entry();

    // Act
    await putSession(DEV, false).expect(200);
    await underTest();

    // Assert
    expect((await ticket())?.testChoice).toEqual({ isTested: false, lock: "under_test" });
    expect((await choices())[DEV]).toEqual({ isTested: false, lock: "under_test" });
    expect(codeOf(await putTicket(true).expect(409))).toBe("branch_under_test");
    expect(codeOf(await putSession(DEV, true).expect(409))).toBe("branch_under_test");
    expect(stored()[0]?.isTested).toBe(false);
  });

  it("is too late once the branch is validated", async () => {
    // Arrange
    session(DEV, path(), "job-done", "aaaaaaa1");
    doc();
    entry();
    await underTest("merging");

    // Act, Assert
    expect((await ticket())?.testChoice?.lock).toBe("merging");
    expect(codeOf(await putTicket(true).expect(409))).toBe("merge_started");
  });

  it("is too late while its landing runs, and free again once that landing ended without merging it", async () => {
    // Arrange
    session(DEV, path(), "job-done", "aaaaaaa1");
    doc();
    entry();
    await ctx.db.insert(sessionLandings).values({ sessionId: "s-landing", worktree: WORKTREE, worktreePath: path(), sha: "aaaaaaa1", landedSessionId: DEV, developingSessionId: DEV, changelog: null, subject: "feat(home): export", linkedAt: new Date("2026-11-23T09:40:00Z") });
    session("s-landing", root, "working");

    // Act
    const during = [(await ticket())?.testChoice?.lock, (await choices())[DEV]?.lock];
    const refused = await putSession(DEV, false);
    session("s-landing", root, "job-done");
    entry("failed");

    // Assert
    expect(during).toEqual(["merging", "merging"]);
    expect([refused.status, codeOf(refused)]).toEqual([409, "merge_started"]);
    expect((await choices())[DEV]?.lock).toBeNull();
    await putSession(DEV, false).expect(200);
  });

  it("is too late for a merged work", async () => {
    // Arrange
    session(DEV);
    doc({ status: "done", landed: { sha: "bbbbbbb2", at: null } });

    // Act, Assert
    expect(codeOf(await putTicket(false).expect(409))).toBe("merge_started");
  });

  it("returns 404 for an unknown session or ticket, 400 for no value", async () => {
    // Act, Assert
    doc();
    await putSession("nope", true).expect(404);
    await request(ctx.app).put(`/v1/projects/${id}/tickets/9/test-choice`).send({ isTested: true }).expect(404);
    await request(ctx.app).put(`/v1/projects/${id}/tickets/1/test-choice`).send({}).expect(400);
  });
});
