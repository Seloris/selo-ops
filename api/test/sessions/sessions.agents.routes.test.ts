import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { AGENT_RESUME_TITLE } from "../../src/features/sessions/sessions.orchestrators.js";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { sessionArchives, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { qaRuns } from "../../src/features/qa/qa.table.js";
import { buildProjectFile, buildQaRun, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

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
    it("lists each project's agents, the bug monitor in Selo Ops' own project alone, never launched, on by default but the researcher and qa-tester asleep", async () => {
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
          row(anyKey, seloOpsId, "researcher", false),
          row(anyKey, seloOpsId, "qaTester", false),
          row(ledgerKey, ledgerId, "devAgent", true),
          row(ledgerKey, ledgerId, "researcher", false),
          row(ledgerKey, ledgerId, "qaTester", false),
        ]),
      );
      expect(listed).toHaveLength(7);
    });

    it("gives the qa-tester its latest recette", async () => {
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
      file(CHILD_ID, ledger, "job-done");
      await watch.tick();

      // Assert
      expect(ctx.resumes).toEqual([]);
      expect(await read("orchestratorEvents")).toMatchObject({ [AGENT_ID]: [{ sessionId: CHILD_ID, state: "job-done" }] });
    });

    it("switched on again, resumes the stopped dev agent with a prompt that is never its request", async () => {
      // Arrange
      await devAgent();
      await toggle(ledgerId, "devAgent", false).expect(204);

      // Act
      await toggle(ledgerId, "devAgent", true).expect(204);

      // Assert
      expect(await read("disabledAgents")).toEqual({});
      expect(ctx.resumes.map((r) => r.sessionId)).toEqual([AGENT_ID]);
      expect(ctx.resumes[0]!.prompt.startsWith(AGENT_RESUME_TITLE)).toBe(true);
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

    it("switched off, stops the bug monitor's session and refuses a « Bug » analysis under it, as « Moniteur de bugs » off", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "working");
      file(CHILD_ID, ledger, "job-done");

      // Act
      await toggle(seloOpsId, "bugMonitor", false).expect(204);
      const analysis = await request(ctx.app).post(`/v1/sessions/${CHILD_ID}/bug-analysis`).send({}).expect(422);

      // Assert
      expect(ctx.stops).toEqual([AGENT_JOB]);
      expect(analysis.body).toMatchObject({ code: "bug_monitor_off" });
    });

    it("answers 404 for the bug monitor of a project other than Selo Ops' own, and 400 for an unknown agent", async () => {
      // Act / Assert
      await toggle(ledgerId, "bugMonitor", false).expect(404);
      await toggle(ledgerId, "other", false).expect(400);
      expect(await read("disabledAgents")).toBeUndefined();
    });
  });

  describe("the researcher's and the qa-tester's switch (`researcher` BR-02, `qa` BR-06)", () => {
    it("switched on, wakes the researcher on its own model with its instructions alone; switched off, stops it", async () => {
      // Arrange
      await request(ctx.app).put(`/v1/projects/${ledgerId}/agents/researcher`).send({ model: "haiku" }).expect(204);

      // Act
      await toggle(ledgerId, "researcher", true).expect(204);
      file(AGENT_ID, ledger, "turn-ended");
      const on = await agents();
      await toggle(ledgerId, "researcher", false).expect(204);

      // Assert
      expect(ctx.launches).toHaveLength(1);
      expect(ctx.launches[0]).toMatchObject({ model: "haiku", isAutoMode: true });
      expect(ctx.launches[0]?.command.startsWith("Selo Ops' researcher instructions")).toBe(true);
      expect(on.find((a) => a.targetId === ledgerId && a.kind === "researcher")).toMatchObject({ sessionId: AGENT_ID, isEnabled: true, model: "haiku" });
      expect((await agents()).find((a) => a.targetId === ledgerId && a.kind === "researcher")?.isEnabled).toBe(false);
      expect(ctx.stops).toEqual([AGENT_JOB]);
    });

    it("switched on, wakes the qa-tester with its instructions alone, on « Modèle des sessions » by default", async () => {
      // Act
      await toggle(ledgerId, "qaTester", true).expect(204);

      // Assert
      expect(ctx.launches[0]?.command.startsWith("Selo Ops' qa-tester instructions")).toBe(true);
      expect(await read("awakeAgents")).toEqual({ [ledgerId]: ["qaTester"] });
    });

    it("refuses to reset the researcher while it sleeps", async () => {
      // Act
      const res = await reset(ledgerId, "researcher");

      // Assert
      expect(res.status).toBe(409);
      expect(ctx.launches).toHaveLength(0);
    });
  });

  describe("POST /v1/projects/:id/agents/:kind/reset", () => {
    it("archives the dev agent's session and starts a new one, its children moved to it", async () => {
      // Arrange
      await devAgent();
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
      expect(ctx.resumes).toEqual([]);
    });

    it("forgets the bug monitor, its session archived, and the watch starts a new one", async () => {
      // Arrange
      const watch = ctx.watch();
      await watch.tick();
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: AGENT_ID }));
      file(AGENT_ID, seloOps, "turn-ended");
      ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-3a7c", sessionId: NEXT_ID }));

      // Act
      await reset(seloOpsId, "bugMonitor").expect(204);
      await watch.tick();

      // Assert
      expect((await ctx.db.select().from(sessionArchives)).map((a) => a.sessionId)).toEqual([AGENT_ID]);
      await vi.waitFor(async () => expect(await read("bugMonitorState")).toMatchObject({ sessionId: NEXT_ID, predecessors: [AGENT_ID] }));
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
