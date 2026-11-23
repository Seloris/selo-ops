import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackgroundJob } from "../../src/features/launches/launches.launcher.js";
import { sessionLinks, sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf, transcriptFolderOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `bug-monitor` BR-08, `sessions-live` FR-99: a session the person sends to the bug monitor for analysis starts one
// analysis session at once, the recorded monitor as its parent (a fake launcher here, never `claude`).

const MONITOR_ID = "9b2e4f61-3c7a-4d18-a5e0-6f1c8b3d2e47";
const ANALYSIS_ID = "2d8f6a13-7e4b-4c90-b1a5-3e9c0d7f6b28";
const SUCCESSOR_ID = "c4e2a817-9d3b-4f60-b5a1-7e8d0c2f9b34";
const SESSION_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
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
    ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
    ctx.seed.project(buildProjectFile({ root: ledger }));
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: ANALYSIS_ID }));
  });

  const switches = (bugMonitor: boolean, cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch, bugMonitor } }).expect(200);
  const state = async (): Promise<State> => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugMonitorState"));
    return (row?.value ?? { sessionId: null, events: [] }) as State;
  };
  const writeState = (value: State) => createAppSettingsRepository(ctx.db).write("bugMonitorState", value);
  const seedSession = (run: Parameters<typeof buildRun>[0] = {}) =>
    ctx.seed.session(buildSessionFile({ sessionId: SESSION_ID, root: ledger, current: buildRun({ phase: "working", request: "Ajoute un tag", recap: { text: "Tag ajouté" }, ...run }) }));
  const seedMonitor = async () => {
    await writeState({ sessionId: MONITOR_ID, events: [] });
    // A CLI session, so that it can be resumed (`session` BR-28) and followed after a `/clear` (BR-10).
    await ctx.db.insert(sessionLinks).values({ sessionId: MONITOR_ID, origin: "cli", jobId: MONITOR_JOB, bridgeSessionId: null, desktopSessionId: null });
    ctx.seed.session(buildSessionFile({ sessionId: MONITOR_ID, root: seloOps, current: buildRun({ phase: "turn-ended", request: "monitor" }) }));
  };
  const ready = async () => {
    await switches(true, true);
    await seedMonitor();
    seedSession();
  };
  // One answer per launch, in order.
  const answerLaunches = (...ids: string[]) => {
    let n = 0;
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: `bg-${String(n)}`, sessionId: ids[n++] ?? null }));
  };
  const analyse = (id: string, body: Record<string, unknown> = {}) => request(ctx.app).post(`/v1/sessions/${id}/bug-analysis`).send(body);

  it("starts one analysis session in Selo Ops' checkout, in auto mode, the monitor as its parent, nothing queued", async () => {
    // Arrange
    await ready();

    // Act
    await analyse(SESSION_ID, { text: "  Le bouton reste gris  " }).expect(204);

    // Assert
    expect(ctx.launches).toHaveLength(1);
    const [launch] = ctx.launches;
    expect(slash(launch!.cwd)).toBe(seloOps);
    expect(launch!.isAutoMode).toBe(true);
    expect(launch!.command.startsWith(`Retour bug sur la session ${SESSION_ID} (« Ajoute un tag ») :\nLe bouton reste gris\n\n`)).toBe(true);
    expect(launch!.command).toContain(`Session ${SESSION_ID} · project ledger-api · folder ${ledger}`);
    expect(launch!.command).toContain("   Recap: Tag ajouté");
    expect(launch!.command).toContain("start no session: a fix the person accepts goes to Selo Ops' dev agent (step 6), commit nothing");
    expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId, p.how])).toEqual([[ANALYSIS_ID, MONITOR_ID, "named"]]);
    expect(await state()).toMatchObject({ sessionId: MONITOR_ID, events: [], analyses: [ANALYSIS_ID] });
    const listed = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; parentId: string | null; request: string }[] };
    expect(listed.sessions.find((s) => s.id === ANALYSIS_ID)).toMatchObject({ parentId: MONITOR_ID, request: `Retour bug sur la session ${SESSION_ID} (« Ajoute un tag ») : Le bouton reste gris` });
  });

  it("flags an analysis session it started, and neither the monitor nor the analysed session", async () => {
    // Arrange
    await ready();
    await analyse(SESSION_ID).expect(204);
    ctx.seed.session(buildSessionFile({ sessionId: ANALYSIS_ID, root: seloOps, current: buildRun({ phase: "working", request: "analysis" }) }));

    // Act
    const listed = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; isBugAnalysis: boolean }[] };

    // Assert
    expect(listed.sessions.filter((s) => s.isBugAnalysis).map((s) => s.id)).toEqual([ANALYSIS_ID]);
    expect(listed.sessions.find((s) => s.id === MONITOR_ID)?.isBugAnalysis).toBe(false);
  });

  it("asks the analysis to name each new bug's id in its reply", async () => {
    // Arrange
    await ready();

    // Act
    await analyse(SESSION_ID).expect(204);

    // Assert
    expect(ctx.launches[0]!.command).toContain("name each new bug's id in your reply");
  });

  it("names the session by its name when it has one, and starts one session per send, a blank text being none", async () => {
    // Arrange
    await ready();
    await request(ctx.app).put(`/v1/sessions/${SESSION_ID}/name`).send({ text: "Tags" }).expect(204);

    // Act
    await analyse(SESSION_ID, { text: "   " }).expect(204);
    await analyse(SESSION_ID).expect(204);

    // Assert
    expect(ctx.launches).toHaveLength(2);
    for (const launch of ctx.launches) expect(launch.command.startsWith(`Retour bug sur la session ${SESSION_ID} (« Tags ») :\n\n`)).toBe(true);
  });

  // `bug-monitor` BR-16: a request wakes the monitor, « Moniteur de bugs : écoute des sessions » left off.
  it("starts the monitor first when none is recorded, then the analysis under it, listening left off", async () => {
    // Arrange
    await switches(false, true);
    seedSession();
    answerLaunches(MONITOR_ID, ANALYSIS_ID);

    // Act
    await analyse(SESSION_ID).expect(204);

    // Assert
    expect(ctx.launches).toHaveLength(2);
    expect(ctx.launches[0]!.command).toContain("You are Selo Ops' bug monitor");
    expect(await state()).toMatchObject({ sessionId: MONITOR_ID, analyses: [ANALYSIS_ID] });
    expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId])).toEqual([[ANALYSIS_ID, MONITOR_ID]]);
    expect((await request(ctx.app).get("/v1/settings").expect(200)).body).toMatchObject({ seloOps: { bugMonitor: false } });
  });

  it("starts one monitor for two requests at once, each analysis under it", async () => {
    // Arrange
    await switches(false, true);
    seedSession();
    answerLaunches(MONITOR_ID, ANALYSIS_ID, SUCCESSOR_ID);

    // Act
    await Promise.all([analyse(SESSION_ID).expect(204), analyse(SESSION_ID).expect(204)]);

    // Assert
    expect(ctx.launches.filter((l) => l.command.includes("You are Selo Ops' bug monitor"))).toHaveLength(1);
    expect(ctx.launches).toHaveLength(3);
    expect((await ctx.db.select().from(sessionParents)).map((p) => p.parentId)).toEqual([MONITOR_ID, MONITOR_ID]);
  });

  it("refuses the request with the failed start's reason, no monitor recorded, nothing else started", async () => {
    // Arrange
    await switches(false, true);
    seedSession();
    ctx.answerLaunch(() => Promise.reject(new Error("boom")));

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(502)).body.code).toBe("launch_failed");
    expect(ctx.launches).toHaveLength(1);
    expect((await state()).sessionId).toBeNull();
  });

  it("refuses the request when Claude Code starts the monitor without naming its job, no monitor recorded", async () => {
    // Arrange
    await switches(false, true);
    seedSession();
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: MONITOR_ID }));

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(502)).body.code).toBe("bug_monitor_unnamed");
    expect((await state()).sessionId).toBeNull();
  });

  it("refuses a second request within a minute of an unnamed start, starting no other monitor", async () => {
    // Arrange: the unnamed monitor may still run (BR-16).
    await switches(false, true);
    seedSession();
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: null, sessionId: MONITOR_ID }));
    await analyse(SESSION_ID).expect(502);

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(502)).body.code).toBe("bug_monitor_unnamed");
    expect(ctx.launches).toHaveLength(1);
  });

  it("answers 422 bug_monitor_off while its row's switch is off, nothing started", async () => {
    // Arrange
    await switches(true, true);
    seedSession();
    await request(ctx.app).put(`/v1/projects/${rootKeyOf(seloOps)}/agents/bugMonitor`).send({ isEnabled: false }).expect(204);

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(422)).body.code).toBe("bug_monitor_off");
    expect(ctx.launches).toEqual([]);
  });

  it("answers with the launch's own error when Claude Code fails to start it", async () => {
    // Arrange
    await ready();
    ctx.answerLaunch(() => Promise.reject(new Error("boom")));

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(502)).body.code).toBe("launch_failed");
    expect((await state()).analyses ?? []).toEqual([]);
  });

  it("answers 404 for a session the export does not list", async () => {
    // Arrange
    await switches(true, true);
    await seedMonitor();

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(404)).body.code).toBe("not_found");
    expect(ctx.launches).toEqual([]);
  });

  it("answers 404 for a session outside selo, and for a launch the export has not seen yet", async () => {
    // Arrange
    await switches(true, true);
    await seedMonitor();
    const cwd = ctx.code.folder("scratch");
    const outside = buildRunningStatusFile({ cwd });
    ctx.seed.running(outside);
    ctx.seed.transcript(transcriptFolderOf(cwd), outside.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);
    ctx.answerLaunch(() => Promise.resolve<BackgroundJob>({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
    await request(ctx.app)
      .post(`/v1/projects/${rootKeyOf(ledger)}/sessions`)
      .send({ folder: ledger, command: "/selo-flow:pilot Ajoute un tag", title: "Ajoute un tag", isAutoMode: false })
      .expect(201);
    const listed = (await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; isOutsideSelo: boolean; flow: string }[] };
    expect(listed.sessions.find((s) => s.id === outside.sessionId)?.isOutsideSelo).toBe(true);
    expect(listed.sessions.find((s) => s.id === LAUNCHED_SESSION_ID)?.flow).toBe("launch");

    // Act, Assert
    expect((await analyse(outside.sessionId).expect(404)).body.code).toBe("not_found");
    expect((await analyse(LAUNCHED_SESSION_ID).expect(404)).body.code).toBe("not_found");
    expect(ctx.launches).toHaveLength(1);
  });

  it("answers 400 for a text over 2000 characters", async () => {
    // Arrange
    await ready();

    // Act, Assert
    expect((await analyse(SESSION_ID, { text: "x".repeat(2001) }).expect(400)).body.code).toBe("validation_failed");
    await analyse(SESSION_ID, { text: "x".repeat(2000) }).expect(204);
  });

  it("answers 422 is_bug_monitor for the monitor itself", async () => {
    // Arrange
    await switches(true, true);
    await seedMonitor();

    // Act, Assert
    expect((await analyse(MONITOR_ID).expect(422)).body.code).toBe("is_bug_monitor");
    expect(ctx.launches).toEqual([]);
  });

  it("answers 422 cli_launch_off, nothing started", async () => {
    // Arrange
    await switches(true, false);
    await seedMonitor();
    seedSession();

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(422)).body.code).toBe("cli_launch_off");
    expect(ctx.launches).toEqual([]);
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

  describe("the analysis session in the monitor's events (`bug-monitor` BR-03)", () => {
    const analysisFile = (phase: "working" | "job-done") => ctx.seed.session(buildSessionFile({ sessionId: ANALYSIS_ID, root: seloOps, current: buildRun({ phase, request: "Retour bug" }) }));

    it("is no event when it enters « Job done », the analysed session still being one", async () => {
      // Arrange: started, then the CLI mode off so that the events stay queued (BR-04).
      await ready();
      await analyse(SESSION_ID).expect(204);
      await switches(true, false);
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
      await ready();
      await analyse(SESSION_ID).expect(204);
      await switches(true, false);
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

  // `bug-monitor` BR-15, `workbench` FR-40: a bug noted from the Dashboard Projet, on the person's text alone.
  describe("POST /v1/bugs/notes", () => {
    const note = (body: Record<string, unknown>) => request(ctx.app).post("/v1/bugs/notes").send(body);

    it("starts one analysis session on the text alone, the monitor as its parent, on the model chosen", async () => {
      // Arrange
      await ready();

      // Act
      await note({ text: "  Le compteur de bugs reste à zéro  ", model: "sonnet" }).expect(204);

      // Assert
      expect(ctx.launches).toHaveLength(1);
      const [launch] = ctx.launches;
      expect(slash(launch!.cwd)).toBe(seloOps);
      expect(launch).toMatchObject({ isAutoMode: true, model: "sonnet" });
      expect(launch!.command.startsWith("Bug noté depuis le Dashboard Projet :\nLe compteur de bugs reste à zéro\n\n")).toBe(true);
      expect(launch!.command).toContain("search the sessions and the code");
      expect(launch!.command).toContain("your own session's id");
      expect(launch!.command).toContain("start no session: a fix the person accepts goes to Selo Ops' dev agent (step 6), commit nothing");
      expect(launch!.command).not.toContain(`Session ${SESSION_ID}`);
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId, p.how])).toEqual([[ANALYSIS_ID, MONITOR_ID, "named"]]);
      expect(await state()).toMatchObject({ sessionId: MONITOR_ID, events: [], analyses: [ANALYSIS_ID] });
    });

    it("starts it on « Selon Claude Code » for a null model, and on « Modèle des sessions » with none given", async () => {
      // Arrange
      await ready();
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { sessionModel: "haiku" } }).expect(200);

      // Act
      await note({ text: "Bug A", model: null }).expect(204);
      await note({ text: "Bug B" }).expect(204);

      // Assert
      expect(ctx.launches.map((l) => l.model)).toEqual([null, "haiku"]);
    });

    it("starts the monitor first when none is recorded, then the note's analysis under it, listening left off", async () => {
      // Arrange
      await switches(false, true);
      answerLaunches(MONITOR_ID, ANALYSIS_ID);

      // Act
      await note({ text: "Bug" }).expect(204);

      // Assert
      expect(ctx.launches).toHaveLength(2);
      expect(ctx.launches[1]!.command.startsWith("Bug noté depuis le Dashboard Projet :")).toBe(true);
      expect(await state()).toMatchObject({ sessionId: MONITOR_ID, analyses: [ANALYSIS_ID] });
    });

    it("answers 422 bug_monitor_off while its row's switch is off, and cli_launch_off while the CLI mode is off, nothing started", async () => {
      // Arrange
      await seedMonitor();
      await switches(true, false);
      const cliOff = await note({ text: "Bug" }).expect(422);
      await switches(true, true);
      await request(ctx.app).put(`/v1/projects/${rootKeyOf(seloOps)}/agents/bugMonitor`).send({ isEnabled: false }).expect(204);

      // Act
      const rowOff = await note({ text: "Bug" }).expect(422);

      // Assert
      expect(cliOff.body.code).toBe("cli_launch_off");
      expect(rowOff.body.code).toBe("bug_monitor_off");
      expect(ctx.launches).toEqual([]);
    });

    it.each([
      ["an empty text", { text: "   " }],
      ["a text over 2000 characters", { text: "a".repeat(2001) }],
      ["an unknown model", { text: "Bug", model: "gpt" }],
    ])("answers 400 for %s", async (_name, body) => {
      // Arrange
      await ready();

      // Act, Assert
      await note(body).expect(400);
      expect(ctx.launches).toEqual([]);
    });
  });
});
