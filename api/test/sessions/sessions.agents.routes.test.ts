import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { AGENT_RESUME_TITLE, apiUrlLineOf } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { qaRuns } from "../../src/features/qa/qa.table.js";
import { buildProjectFile, buildQaRun, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { API_URL, BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// sessions-live FR-103, `bug-monitor` BR-12, `dev-agent` BR-06: each project's agents, switched off, on and reset by
// the person (a fake launcher and stopper here, never `claude`).

const AGENT_ID = LAUNCHED_SESSION_ID;
const AGENT_JOB = "bg-1234";
const NEXT_ID = "3a7c1e90-5b2d-4f86-8e14-c9d0b2a6f357";
const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const slash = (path: string) => path.replace(/\\/g, "/");

describe("agents", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let seloOps: string;
  let ledger: string;
  let seloOpsId: string;
  let ledgerId: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    ledger = slash(ctx.code.repo("ledger-api"));
    seloOpsId = rootKeyOf(seloOps);
    ledgerId = rootKeyOf(ledger);
    ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
    ctx.seed.project(buildProjectFile({ root: ledger }));
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: true, bugMonitor: true } }).expect(200);
  });

  const file = (sessionId: string, root: string, phase: ExportRun["phase"], request = "Ajoute un tag") => ctx.seed.session(buildSessionFile({ sessionId, root, current: buildRun({ phase, request }) }));
  const agents = async () => sessionsListSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body).agents;
  const toggle = (projectId: string, kind: string, isEnabled: boolean) => request(ctx.app).put(`/v1/projects/${projectId}/agents/${kind}`).send({ isEnabled });
  const reset = (projectId: string, kind: string) => request(ctx.app).post(`/v1/projects/${projectId}/agents/${kind}/reset`);
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  // The ledger's dev agent started and seen working by the export.
  const devAgent = async () => {
    await request(ctx.app).post(`/v1/projects/${ledgerId}/dev-agent`).expect(200);
    file(AGENT_ID, ledger, "working");
  };

  describe("GET /v1/sessions", () => {
    it("lists each project's agents, the bug monitor in Selo Ops' own project alone, never launched, on by default, then « Recherche » and « Recette » with no session", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");
      file(NEXT_ID, seloOps, "working");

      // Act
      const listed = await agents();

      // Assert
      const ledgerKey = listed.find((a) => a.targetId === ledgerId)!.projectId;
      const row = (projectId: string, targetId: string, kind: string, isEnabled: boolean) => ({ projectId, targetId, kind, sessionId: null, isEnabled, model: "default", pendingProposals: 0, lastRecette: null });
      const anyKey = expect.any(String) as unknown as string;
      expect(listed).toEqual(
        expect.arrayContaining([
          row(anyKey, seloOpsId, "bugMonitor", true),
          row(anyKey, seloOpsId, "devAgent", true),
          row(anyKey, seloOpsId, "researcher", true),
          row(anyKey, seloOpsId, "qaTester", true),
          row(ledgerKey, ledgerId, "devAgent", true),
          row(ledgerKey, ledgerId, "researcher", true),
          row(ledgerKey, ledgerId, "qaTester", true),
        ]),
      );
      expect(listed).toHaveLength(7);
    });

    it("gives « Recette » the project's latest recette", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");
      await ctx.db.insert(qaRuns).values(buildQaRun({ projectId: ledgerId, agentSessionId: AGENT_ID, outcome: "reported", report: { summary: "ok", checks: [] } }));

      // Act
      const listed = await agents();

      // Assert
      expect(listed.find((a) => a.targetId === ledgerId && a.kind === "qaTester")?.lastRecette).toMatchObject({ mode: "targeted", state: "reported", counts: { passed: 0, failed: 0, blocked: 0 } });
    });
  });

  describe("PUT /v1/projects/:id/agents/:kind", () => {
    it("switched off, stops the dev agent's session, keeps it off and starts none on « Agent dev »", async () => {
      // Arrange
      await devAgent();

      // Act
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Assert
      expect(ctx.stops).toEqual([AGENT_JOB]);
      expect(await read("disabledAgents")).toEqual({ [ledgerId]: ["devAgent"] });
      expect((await agents()).find((a) => a.targetId === ledgerId)).toMatchObject({ sessionId: AGENT_ID, isEnabled: false });
    });

    it("refuses to start a dev agent switched off before it ever ran", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Act
      const response = await request(ctx.app).post(`/v1/projects/${ledgerId}/dev-agent`).expect(409);

      // Assert
      expect(response.body).toMatchObject({ code: "agent_disabled" });
      expect(ctx.launches).toEqual([]);
    });

    it("sends a dev agent switched off none of its children's events, kept until it is on again", async () => {
      // Arrange
      await devAgent();
      // The monitor off: its start would take the child's launch answer as its own session, which is no event.
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-5e1b", sessionId: CHILD_ID }));
      await request(ctx.app).post(`/v1/projects/${ledgerId}/sessions`).send({ folder: ledger, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: true, parentSessionId: AGENT_ID }).expect(201);
      file(CHILD_ID, ledger, "working");
      const watch = ctx.watch();
      await watch.tick();
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Act
      file(CHILD_ID, ledger, "awaiting-commit");
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect(await read("orchestratorEvents")).toMatchObject({ [AGENT_ID]: [{ sessionId: CHILD_ID, state: "awaiting-commit" }] });
    });

    it("switched on again, resumes the stopped dev agent with a prompt that is never its request, the current API address in it (`session` BR-60)", async () => {
      // Arrange
      await devAgent();
      await toggle(ledgerId, "devAgent", false).expect(204);
      await ctx.db.delete(appSettings).where(eq(appSettings.key, "devAgentApiUrls"));

      // Act
      await toggle(ledgerId, "devAgent", true).expect(204);

      // Assert
      expect(await read("disabledAgents")).toEqual({});
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([AGENT_ID]);
      expect(ctx.resumes[0]!.prompt.startsWith(AGENT_RESUME_TITLE)).toBe(true);
      expect(ctx.resumes[0]!.prompt).toContain(`Selo Ops' API is now at ${API_URL}`);
      expect(ctx.resumes[0]!.prompt.endsWith("\n\nAnswer the person in French.")).toBe(true);
      expect(await read("devAgentApiUrls")).toEqual({ [AGENT_ID]: API_URL });
    });

    // `session` BR-28: a resume whose job ended at once leaves the export on the stopped run, no prompt in it.
    it("switched on again after a resume that never showed, resumes the stopped dev agent once 2 minutes passed, no API restart", async () => {
      // Arrange
      await devAgent();
      await toggle(ledgerId, "devAgent", false).expect(204);
      await toggle(ledgerId, "devAgent", true).expect(204);
      await toggle(ledgerId, "devAgent", true).expect(204);
      const whileReplied = ctx.resumes.length;
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());

      // Act
      await toggle(ledgerId, "devAgent", true).expect(204);

      // Assert
      expect(whileReplied).toBe(1);
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([AGENT_ID, AGENT_ID]);
    });

    it("switched on again after a resume that never showed, resumes the stopped bug monitor once 2 minutes passed", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "stopped");
      await toggle(seloOpsId, "bugMonitor", true).expect(204);
      const sent = ctx.resumes.length;
      ctx.clock.set(new Date(ctx.clock.now().getTime() + 2 * 60_000).toISOString());

      // Act
      await toggle(seloOpsId, "bugMonitor", true).expect(204);

      // Assert
      expect(sent).toBe(1);
      expect(ctx.resumes).toHaveLength(2);
    });

    it("switched on again, starts a dev agent never launched", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Act
      await toggle(ledgerId, "devAgent", true).expect(204);

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect((await agents()).find((a) => a.targetId === ledgerId)).toMatchObject({ sessionId: AGENT_ID, isEnabled: true });
    });

    it("keeps the bug monitor from starting while it is off, and lets the watch start it once on", async () => {
      // Arrange
      await toggle(seloOpsId, "bugMonitor", false).expect(204);
      const watch = ctx.watch();

      // Act
      await watch.tick();
      const whileOff = ctx.launches.length;
      await toggle(seloOpsId, "bugMonitor", true).expect(204);
      await watch.tick();

      // Assert
      expect(whileOff).toBe(0);
      await vi.waitFor(() => expect(ctx.launches).toHaveLength(1));
    });

    it("switched off, stops the bug monitor's session", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "working");

      // Act
      await toggle(seloOpsId, "bugMonitor", false).expect(204);

      // Assert
      expect(ctx.stops).toEqual([AGENT_JOB]);
    });

    it("switched on again, resumes the stopped bug monitor with a prompt naming the API that sends it", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "working");
      await toggle(seloOpsId, "bugMonitor", false).expect(204);

      // Act
      await toggle(seloOpsId, "bugMonitor", true).expect(204);

      // Assert
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([AGENT_ID]);
      expect(ctx.resumes[0]!.prompt.startsWith(AGENT_RESUME_TITLE)).toBe(true);
      expect(ctx.resumes[0]!.prompt).toContain(apiUrlLineOf(API_URL));
      expect(ctx.resumes[0]!.prompt.endsWith("\n\nAnswer the person in French.")).toBe(true);
    });

    it("switched on with no monitor recorded, starts it while listening", async () => {
      // Arrange
      await toggle(seloOpsId, "bugMonitor", false).expect(204);

      // Act
      await toggle(seloOpsId, "bugMonitor", true).expect(204);

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID });
    });

    // `bug-monitor` BR-02: listening off, nothing starts nor resumes the monitor.
    it("switched on while listening is off, saves the switch, then refuses with 409 bug_monitor_not_listening, starting none", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);
      await toggle(seloOpsId, "bugMonitor", false).expect(204);

      // Act
      const res = await toggle(seloOpsId, "bugMonitor", true).expect(409);

      // Assert
      expect(res.body).toMatchObject({ code: "bug_monitor_not_listening" });
      expect(ctx.launches).toEqual([]);
      expect(await read("bugMonitorState")).toBeUndefined();
      expect(await read("disabledAgents")).toEqual({});
    });

    it("switched on while listening is off, leaves its stopped session stopped, refused with 409 bug_monitor_not_listening", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "stopped");
      await toggle(seloOpsId, "bugMonitor", false).expect(204);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);

      // Act
      const res = await toggle(seloOpsId, "bugMonitor", true).expect(409);

      // Assert
      expect(res.body).toMatchObject({ code: "bug_monitor_not_listening" });
      expect(ctx.resumes).toEqual([]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("answers 404 for the bug monitor of a project other than Selo Ops' own, and 400 for an unknown agent", async () => {
      // Act / Assert
      await toggle(ledgerId, "bugMonitor", false).expect(404);
      await toggle(ledgerId, "other", false).expect(400);
      expect(await read("disabledAgents")).toBeUndefined();
    });
  });

  describe("« Recherche » and « Recette » (`researcher` BR-06, `qa` BR-01)", () => {
    it("keeps their model, and has no switch nor reset: 404, nothing started", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");

      // Act
      await request(ctx.app).put(`/v1/projects/${ledgerId}/agents/researcher`).send({ model: "haiku" }).expect(204);
      const toggled = await toggle(ledgerId, "qaTester", true);
      const reseted = await reset(ledgerId, "researcher");

      // Assert
      expect((await agents()).find((a) => a.targetId === ledgerId && a.kind === "researcher")).toMatchObject({ sessionId: null, isEnabled: true, model: "haiku" });
      expect(toggled.status).toBe(404);
      expect(reseted.status).toBe(404);
      expect(ctx.launches).toHaveLength(0);
    });

    it("keeps the dev agent's model stored beside theirs", async () => {
      // Arrange
      file(CHILD_ID, ledger, "working");
      await request(ctx.app).put(`/v1/projects/${ledgerId}/agents/qaTester`).send({ model: "opus" }).expect(204);
      await request(ctx.app).put(`/v1/projects/${ledgerId}/agents/devAgent`).send({ model: "haiku" }).expect(204);

      // Act
      const listed = await agents();

      // Assert
      expect(listed.find((a) => a.targetId === ledgerId && a.kind === "devAgent")?.model).toBe("haiku");
      expect(listed.find((a) => a.targetId === ledgerId && a.kind === "qaTester")?.model).toBe("opus");
    });
  });

  // sessions-live FR-103, `bug-monitor` BR-02: a click on the monitor's row.
  describe("POST /v1/projects/:id/bug-monitor", () => {
    const open = (projectId: string) => request(ctx.app).post(`/v1/projects/${projectId}/bug-monitor`);

    it("starts the monitor when none is recorded, listening, and gives the recorded one after, listening off too", async () => {
      // Act
      const first = await open(seloOpsId).expect(200);
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);
      const second = await open(seloOpsId).expect(200);

      // Assert
      expect(first.body).toEqual({ sessionId: AGENT_ID });
      expect(second.body).toEqual({ sessionId: AGENT_ID });
      expect(ctx.launches).toHaveLength(1);
    });

    // `bug-monitor` BR-02: one start at a time, a failed one refusing every caller for a minute.
    it("starts one monitor for two clicks at once", async () => {
      // Act
      const [first, second] = await Promise.all([open(seloOpsId).expect(200), open(seloOpsId).expect(200)]);

      // Assert
      expect([first.body, second.body]).toEqual([{ sessionId: AGENT_ID }, { sessionId: AGENT_ID }]);
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses with the failed start's reason, no monitor recorded", async () => {
      // Arrange
      ctx.answerLaunch(() => Promise.reject(new Error("boom")));

      // Act, Assert
      expect((await open(seloOpsId).expect(502)).body.code).toBe("launch_failed");
      expect(await read("bugMonitorState")).toMatchObject({ sessionId: null });
    });

    it("refuses a second click within a minute of an unnamed start, starting no other monitor", async () => {
      // Arrange: the unnamed monitor may still run.
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: AGENT_ID }));
      expect((await open(seloOpsId).expect(502)).body.code).toBe("bug_monitor_unnamed");

      // Act, Assert
      expect((await open(seloOpsId).expect(502)).body.code).toBe("bug_monitor_unnamed");
      expect(ctx.launches).toHaveLength(1);
    });

    it("refuses with 409 bug_monitor_not_listening when none is recorded and listening is off, starting none", async () => {
      // Arrange
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);

      // Act
      const res = await open(seloOpsId).expect(409);

      // Assert
      expect(res.body).toMatchObject({ code: "bug_monitor_not_listening" });
      expect(ctx.launches).toEqual([]);
    });

    it("refuses while its row's switch is off, and answers 404 for a project other than Selo Ops' own", async () => {
      // Arrange
      await toggle(seloOpsId, "bugMonitor", false).expect(204);

      // Act
      const off = await open(seloOpsId).expect(409);
      await open(ledgerId).expect(404);

      // Assert
      expect(off.body).toMatchObject({ code: "agent_disabled" });
      expect(ctx.launches).toEqual([]);
    });
  });

  describe("POST /v1/projects/:id/agents/:kind/reset", () => {
    it("archives the dev agent's session and starts a new one, its children and its queued messages moved to it", async () => {
      // Arrange
      await devAgent();
      // `dev-agent` BR-15: a message the person queued while it worked.
      await ctx.db.insert(appSettings).values({ key: "queuedReplies", value: { [AGENT_ID]: [{ id: "0b9d6f2e-3c1a-4e57-8a0f-6d2b9c4e1a73", prompt: "Et le filtre ?", attachments: [], queuedAt: ctx.clock.now().toISOString() }] } });
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-5e1b", sessionId: CHILD_ID }));
      await request(ctx.app).post(`/v1/projects/${ledgerId}/sessions`).send({ folder: ledger, command: "Ajoute un tag", title: "Ajoute un tag", isAutoMode: true, parentSessionId: AGENT_ID }).expect(201);
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_ID }));

      // Act
      await reset(ledgerId, "devAgent").expect(204);

      // Assert
      expect(ctx.stops).toEqual([AGENT_JOB]);
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([AGENT_ID]);
      expect(await read("devAgents")).toEqual({ [ledgerId]: { sessionId: NEXT_ID, predecessors: [] } });
      expect(await ctx.db.select().from(sessionParents).where(eq(sessionParents.sessionId, CHILD_ID))).toMatchObject([{ parentId: NEXT_ID }]);
      expect(await read("queuedReplies")).toEqual({ [NEXT_ID]: [expect.objectContaining({ prompt: "Et le filtre ?" })] });
      expect(ctx.resumes).toEqual([]);
    });

    it("archives the bug monitor's session and starts a new one itself, listening", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "turn-ended");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_ID }));

      // Act
      await reset(seloOpsId, "bugMonitor").expect(204);

      // Assert
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([AGENT_ID]);
      expect(await read("bugMonitorState")).toMatchObject({ sessionId: NEXT_ID, predecessors: [AGENT_ID] });
      expect(ctx.launches).toHaveLength(2);
    });

    // `project` BR-65.
    it("archives neither agent's session when Claude Code does not trust their folder", async () => {
      // Arrange
      await devAgent();
      const before = ctx.launches.length;
      await ctx.watch().tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "turn-ended");
      ctx.trust.write({ projects: {} });

      // Act
      const monitor = await reset(seloOpsId, "bugMonitor");
      const dev = await reset(ledgerId, "devAgent");

      // Assert
      for (const res of [monitor, dev]) expect(res.body).toMatchObject({ status: 409, code: "folder_not_trusted" });
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID });
      expect(await read("devAgents")).toMatchObject({ [ledgerId]: { sessionId: AGENT_ID } });
      expect(ctx.launches).toHaveLength(before + 1);
    });

    it("archives and forgets the bug monitor's session listening off, starting none", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "turn-ended");
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);

      // Act
      await reset(seloOpsId, "bugMonitor").expect(204);

      // Assert
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([AGENT_ID]);
      expect(await read("bugMonitorState")).toMatchObject({ sessionId: null, predecessors: [AGENT_ID] });
      expect(ctx.launches).toHaveLength(1);
    });

    it("keeps the old dev agent, archived nothing, when the new one fails to start", async () => {
      // Arrange
      await devAgent();
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: null }));

      // Act
      await reset(ledgerId, "devAgent").expect(502);

      // Assert
      expect(await ctx.db.select().from(sessionArchives)).toEqual([]);
      expect(await read("devAgents")).toEqual({ [ledgerId]: { sessionId: AGENT_ID, predecessors: [] } });
    });

    it("refuses while « Lancer les sessions en CLI » is off", async () => {
      // Arrange
      await devAgent();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200);

      // Act
      const response = await reset(ledgerId, "devAgent").expect(409);

      // Assert
      expect(response.body).toMatchObject({ code: "cli_launch_off" });
      expect(ctx.stops).toEqual([]);
    });

    it("refuses while the agent is switched off", async () => {
      // Arrange
      await devAgent();
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Act
      const response = await reset(ledgerId, "devAgent").expect(409);

      // Assert
      expect(response.body).toMatchObject({ code: "agent_disabled" });
      expect(ctx.launches).toHaveLength(1);
    });
  });

  describe("the pushes of an agent's states (`dev-agent` BR-09)", () => {
    const PHONE = "https://push.example.com/send/phone";
    const keys = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
    const setUp = async (choice: { states: string[]; flagged: string[]; notify: string[] } = { states: ["stopped", "turn-ended"], flagged: [AGENT_ID], notify: [AGENT_ID] }) => {
      // The monitor off: its start would take a launch answer of its own.
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { bugMonitor: false } }).expect(200);
      await devAgent();
      await request(ctx.app).post("/v1/push/devices").send({ endpoint: PHONE, expirationTime: null, keys }).expect(204);
      await request(ctx.app).put("/v1/notify").send(choice).expect(200);
      const watch = ctx.watch();
      await watch.tick();
      return watch;
    };

    it("pushes nothing when the dev agent switched off goes « En pause », whatever « Arrêtée » checks", async () => {
      // Arrange
      const watch = await setUp();

      // Act
      await toggle(ledgerId, "devAgent", false).expect(204);
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("pushes nothing by « Tour terminé » when the dev agent's turn ends: it reads « En attente »", async () => {
      // Arrange
      const watch = await setUp({ states: ["turn-ended"], flagged: [], notify: [] });

      // Act
      file(AGENT_ID, ledger, "turn-ended");
      await watch.tick();

      // Assert
      expect(ctx.pushes).toEqual([]);
    });

    it("pushes its « Me notifier » switch as « En attente » when its turn ends", async () => {
      // Arrange
      const watch = await setUp();

      // Act
      file(AGENT_ID, ledger, "turn-ended");
      await watch.tick();

      // Assert
      expect(ctx.pushes.map((p) => (p.payload as { title: string }).title)).toEqual([expect.stringMatching(/^En attente · /) as string]);
    });
  });
});
