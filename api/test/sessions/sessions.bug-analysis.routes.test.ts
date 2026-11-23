import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { sessionLinks } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf, transcriptFolderOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `sessions-live` FR-99, `dev-agent` BR-10: « Faire un retour » « Bug » hands the session to Selo Ops' own project's
// dev agent as a work, starting no session (a fake launcher here, never `claude`); `bug-monitor` BR-03: the analysis
// sessions once started under the monitor stay its own, never events.

const MONITOR_ID = "9b2e4f61-3c7a-4d18-a5e0-6f1c8b3d2e47";
const ANALYSIS_ID = "2d8f6a13-7e4b-4c90-b1a5-3e9c0d7f6b28";
const SUCCESSOR_ID = "c4e2a817-9d3b-4f60-b5a1-7e8d0c2f9b34";
const SESSION_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const DEV_ID = "7f3c2b19-4e8a-4d61-9b0c-2a5e8f1d6c43";
const MONITOR_JOB = "bg-4321";
const slash = (path: string) => path.replace(/\\/g, "/");
type State = { sessionId: string | null; events: Record<string, unknown>[]; predecessors?: string[]; analyses?: string[] };

describe("POST /v1/sessions/{id}/bug-analysis", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let seloOps: string;
  let ledger: string;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
    seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
    ledger = slash(ctx.code.repo("ledger-api"));
    ctx.seed.project(buildProjectFile({ root: ledger }));
  });

  // Seeded by each test that needs it, so that one can go without (checkout_not_found).
  const seedSeloOps = () => ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
  const switches = (bugMonitor: boolean, cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch, bugMonitor } }).expect(200);
  const read = async (key: string) => (await ctx.db.select().from(appSettings).where(eq(appSettings.key, key)))[0]?.value;
  const state = async (): Promise<State> => ((await read("bugMonitorState")) ?? { sessionId: null, events: [] }) as State;
  const queued = async () => ((await read("orchestratorEvents")) ?? {}) as Record<string, { work: { request: string; bugId: string | null } }[]>;
  const writeState = (value: State) => createAppSettingsRepository(ctx.db).write("bugMonitorState", value);
  const recordDevAgent = (root = seloOps) => {
    seedSeloOps();
    return createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(root)]: { sessionId: DEV_ID, predecessors: [] } });
  };
  const seedSession = (run: Parameters<typeof buildRun>[0] = {}) =>
    ctx.seed.session(buildSessionFile({ sessionId: SESSION_ID, root: ledger, current: buildRun({ phase: "working", request: "Ajoute un tag", recap: { text: "Tag ajouté" }, ...run }) }));
  const seedMonitor = async (analyses: string[] = []) => {
    seedSeloOps();
    await writeState({ sessionId: MONITOR_ID, events: [], analyses });
    // A CLI session, so that it can be resumed (`session` BR-28) and followed after a `/clear` (BR-10).
    await ctx.db.insert(sessionLinks).values({ sessionId: MONITOR_ID, origin: "cli", jobId: MONITOR_JOB, bridgeSessionId: null, desktopSessionId: null });
    ctx.seed.session(buildSessionFile({ sessionId: MONITOR_ID, root: seloOps, current: buildRun({ phase: "turn-ended", request: "monitor" }) }));
  };
  const report = (id: string, body: Record<string, unknown> = {}) => request(ctx.app).post(`/v1/sessions/${id}/bug-analysis`).send(body);

  it("hands the session to Selo Ops' dev agent as a work, 202, whatever the session's project, starting no session", async () => {
    // Arrange
    await recordDevAgent();
    seedSession();

    // Act
    const res = await report(SESSION_ID, { text: "  Le bouton reste gris  " }).expect(202);

    // Assert
    expect(res.body).toEqual({ devAgentId: DEV_ID });
    const [work, ...rest] = (await queued())[DEV_ID] ?? [];
    expect(rest).toEqual([]);
    expect(work!.work.bugId).toBeNull();
    expect(work!.work.request.startsWith(`Retour bug sur la session ${SESSION_ID} (« Ajoute un tag ») :\nLe bouton reste gris\n\n`)).toBe(true);
    expect(work!.work.request).toContain(`Session ${SESSION_ID} · project ledger-api · folder ${ledger}`);
    expect(work!.work.request).toContain("   Recap: Tag ajouté");
    expect(work!.work.request).toContain("reproduce it, then fix it");
    expect(ctx.launches).toEqual([]);
    expect(await read("bugMonitorState")).toBeUndefined();
  });

  it("names the session by its name when it has one, a blank text being none, whatever the switches", async () => {
    // Arrange: neither the CLI mode nor the listening gates a hand-off.
    await switches(false, false);
    await recordDevAgent();
    seedSession();
    await request(ctx.app).put(`/v1/sessions/${SESSION_ID}/name`).send({ text: "Tags" }).expect(204);

    // Act
    await report(SESSION_ID, { text: "   " }).expect(202);

    // Assert
    expect((await queued())[DEV_ID]![0]!.work.request.startsWith(`Retour bug sur la session ${SESSION_ID} (« Tags ») :\n\n`)).toBe(true);
  });

  it("answers 409 no_dev_agent while Selo Ops' own project has none, another project's being none of it", async () => {
    // Arrange
    await recordDevAgent(ledger);
    seedSession();

    // Act, Assert
    expect((await report(SESSION_ID).expect(409)).body.code).toBe("no_dev_agent");
    expect(await queued()).toEqual({});
  });

  it("answers 404 checkout_not_found when no project of the export holds Selo Ops' checkout", async () => {
    // Arrange
    await createAppSettingsRepository(ctx.db).write("devAgents", { [rootKeyOf(seloOps)]: { sessionId: DEV_ID, predecessors: [] } });
    seedSession();

    // Act, Assert
    expect((await report(SESSION_ID).expect(404)).body.code).toBe("checkout_not_found");
    expect(await queued()).toEqual({});
  });

  it("answers 404 for a session the export does not list, one outside selo, and a launch the export has not seen yet", async () => {
    // Arrange
    await switches(true, true);
    await recordDevAgent();
    const cwd = ctx.code.folder("scratch");
    const outside = buildRunningStatusFile({ cwd });
    ctx.seed.running(outside);
    ctx.seed.transcript(transcriptFolderOf(cwd), outside.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
    await request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(ledger)}/sessions`)
      .send({ folder: ledger, command: "/selo-flow:pilot Ajoute un tag", title: "Ajoute un tag", isAutoMode: false })
      .expect(201);

    // Act, Assert
    expect((await report(SESSION_ID).expect(404)).body.code).toBe("not_found");
    expect((await report(outside.sessionId).expect(404)).body.code).toBe("not_found");
    expect((await report(LAUNCHED_SESSION_ID).expect(404)).body.code).toBe("not_found");
    expect(await queued()).toEqual({});
  });

  it("answers 400 for a text over 2000 characters", async () => {
    // Arrange
    await recordDevAgent();
    seedSession();

    // Act, Assert
    expect((await report(SESSION_ID, { text: "x".repeat(2001) }).expect(400)).body.code).toBe("validation_failed");
    await report(SESSION_ID, { text: "x".repeat(2000) }).expect(202);
  });

  it("answers 422 is_bug_monitor for the monitor itself", async () => {
    // Arrange
    await recordDevAgent();
    await seedMonitor();

    // Act, Assert
    expect((await report(MONITOR_ID).expect(422)).body.code).toBe("is_bug_monitor");
    expect(await queued()).toEqual({});
  });

  it("reads an analysis queued before as a plain event, sent once as one", async () => {
    // Arrange: a state written while analyses were queued.
    await switches(true, true);
    const legacy = { kind: "analysis", sessionId: "4f0d", project: "ledger-api", folder: "C:/code/ledger-api", request: "Ajoute un tag", recap: null, text: "Regarde" };
    await seedMonitor();
    await writeState({ sessionId: MONITOR_ID, events: [legacy] });

    // Act
    await ctx.watch().tick();

    // Assert
    await vi.waitFor(async () => expect((await state()).events).toEqual([]));
    expect(ctx.resumes).toHaveLength(1);
    expect(ctx.resumes[0]!.prompt).toContain("Events, oldest first:\n1. Session 4f0d · project ledger-api");
  });

  describe("an analysis session once started under the monitor (`bug-monitor` BR-03)", () => {
    const analysisFile = (phase: "working" | "job-done") => ctx.seed.session(buildSessionFile({ sessionId: ANALYSIS_ID, root: seloOps, current: buildRun({ phase, request: "Retour bug" }) }));

    it("is flagged, neither the monitor nor another session being one", async () => {
      // Arrange
      await seedMonitor([ANALYSIS_ID]);
      seedSession();
      analysisFile("working");

      // Act
      const listed = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; isBugAnalysis: boolean }[] };

      // Assert
      expect(listed.sessions.filter((s) => s.isBugAnalysis).map((s) => s.id)).toEqual([ANALYSIS_ID]);
    });

    it("is no event when it enters « Job done », another session still being one", async () => {
      // Arrange: the CLI mode off, so that the events stay queued (BR-04).
      await switches(true, false);
      await seedMonitor([ANALYSIS_ID]);
      seedSession();
      analysisFile("working");
      const watch = ctx.watch();
      await watch.tick();

      // Act
      analysisFile("job-done");
      seedSession({ phase: "job-done" });
      await watch.tick();

      // Assert
      expect((await state()).events.map((e) => e.sessionId)).toEqual([SESSION_ID]);
    });

    it("stays no event once a /clear made a successor the monitor", async () => {
      // Arrange
      await switches(true, false);
      await seedMonitor([ANALYSIS_ID]);
      ctx.answerJobSession((jobId) => (jobId === MONITOR_JOB ? SUCCESSOR_ID : null));
      ctx.seed.session(buildSessionFile({ sessionId: SUCCESSOR_ID, root: seloOps, runs: [], current: null }));
      analysisFile("working");
      const watch = ctx.watch();
      await watch.tick();
      expect(await state()).toMatchObject({ sessionId: SUCCESSOR_ID, predecessors: [MONITOR_ID] });

      // Act
      analysisFile("job-done");
      await watch.tick();

      // Assert
      expect(await state()).toMatchObject({ sessionId: SUCCESSOR_ID, analyses: [ANALYSIS_ID], events: [] });
    });
  });
});
