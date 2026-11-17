import { eq } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { BUG_EVENTS_TITLE } from "../../src/features/sessions/sessions.bugmonitor.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildRunningStatusFile, buildSessionFile, rootKeyOf, transcriptFolderOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `bug-monitor` BR-08, `sessions-live` FR-99: a session the person sends to the bug monitor for analysis, queued with
// its events (a fake launcher here, never `claude`).

const MONITOR_ID = LAUNCHED_SESSION_ID;
const SESSION_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const slash = (path: string) => path.replace(/\\/g, "/");
type State = { sessionId: string | null; events: Record<string, unknown>[] };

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
  });

  const switches = (bugMonitor: boolean, cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch, bugMonitor } }).expect(200);
  const state = async (): Promise<State> => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugMonitorState"));
    return (row?.value ?? { sessionId: null, events: [] }) as State;
  };
  const writeState = (value: State) => createAppSettingsRepository(ctx.db).write("bugMonitorState", value);
  const seedSession = () => ctx.seed.session(buildSessionFile({ sessionId: SESSION_ID, root: ledger, current: buildRun({ phase: "working", request: "Ajoute un tag", recap: { text: "Tag ajouté" } }) }));
  const analyse = (id: string, body: Record<string, unknown> = {}) => request(ctx.app).post(`/v1/sessions/${id}/bug-analysis`).send(body);

  it("queues an analysis with the session's fields as read now and the trimmed text, whatever its state", async () => {
    // Arrange
    await switches(true, true);
    seedSession();

    // Act
    await analyse(SESSION_ID, { text: "  Le bouton reste gris  " }).expect(204);

    // Assert
    expect((await state()).events).toEqual([{ kind: "analysis", sessionId: SESSION_ID, project: "ledger-api", folder: ledger, request: "Ajoute un tag", recap: "Tag ajouté", text: "Le bouton reste gris" }]);
  });

  it("queues no text when it is blank or left out, and queues every send", async () => {
    // Arrange
    await switches(true, true);
    seedSession();

    // Act
    await analyse(SESSION_ID, { text: "   " }).expect(204);
    await analyse(SESSION_ID).expect(204);

    // Assert
    const { events } = await state();
    expect(events).toHaveLength(2);
    expect(events.map((e) => e.text)).toEqual([null, null]);
  });

  it("answers 404 for a session the export does not list", async () => {
    // Arrange
    await switches(true, true);

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(404)).body.code).toBe("not_found");
    expect((await state()).events).toEqual([]);
  });

  it("answers 404 for a session outside selo, and for a launch the export has not seen yet", async () => {
    // Arrange
    await switches(true, true);
    const cwd = ctx.code.folder("scratch");
    const outside = buildRunningStatusFile({ cwd });
    ctx.seed.running(outside);
    ctx.seed.transcript(transcriptFolderOf(cwd), outside.sessionId, [{ type: "user", uuid: "u-1", message: { role: "user", content: "Fix the build" } }]);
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
    expect((await state()).events).toEqual([]);
  });

  it("answers 400 for a text over 2000 characters", async () => {
    // Arrange
    await switches(true, true);
    seedSession();

    // Act, Assert
    expect((await analyse(SESSION_ID, { text: "x".repeat(2001) }).expect(400)).body.code).toBe("validation_failed");
    await analyse(SESSION_ID, { text: "x".repeat(2000) }).expect(204);
  });

  it("answers 422 is_bug_monitor for the monitor itself", async () => {
    // Arrange
    await switches(true, true);
    await writeState({ sessionId: MONITOR_ID, events: [] });
    ctx.seed.session(buildSessionFile({ sessionId: MONITOR_ID, root: seloOps, current: buildRun({ phase: "turn-ended" }) }));

    // Act, Assert
    expect((await analyse(MONITOR_ID).expect(422)).body.code).toBe("is_bug_monitor");
    expect((await state()).events).toEqual([]);
  });

  it.each([
    ["bug_monitor_off", false, true],
    ["cli_launch_off", true, false],
  ] as const)("answers 422 %s, nothing queued", async (code, bugMonitor, cliLaunch) => {
    // Arrange
    await switches(bugMonitor, cliLaunch);
    seedSession();

    // Act, Assert
    expect((await analyse(SESSION_ID).expect(422)).body.code).toBe(code);
    expect((await state()).events).toEqual([]);
  });

  it("keeps a stored state's events without kind and its fixes, each read as what it is", async () => {
    // Arrange: a state written before the analyses.
    await switches(true, true);
    seedSession();
    const legacy = { sessionId: "4f0d", project: "ledger-api", folder: "C:/code/ledger-api", request: "Ajoute un tag", recap: null };
    const fix = { kind: "fix", bugId: "20261117-101500-1", file: "C:/bugs/20261117-101500-1.json" };
    await writeState({ sessionId: MONITOR_ID, events: [legacy, fix] });

    // Act
    await analyse(SESSION_ID, { text: "Regarde la fin" }).expect(204);

    // Assert
    const after = await state();
    expect(after.sessionId).toBe(MONITOR_ID);
    expect(after.events).toEqual([legacy, fix, expect.objectContaining({ kind: "analysis", sessionId: SESSION_ID, text: "Regarde la fin" })]);
  });

  it("sends a queued analysis to the monitor under its own heading, with the person's note", async () => {
    // Arrange
    await switches(true, true);
    seedSession();
    await analyse(SESSION_ID, { text: "Le bouton reste gris" }).expect(204);

    // Act: a new watch starts the monitor, which the export then lists with its turn ended.
    await ctx.watch().tick();
    await vi.waitFor(async () => expect((await state()).sessionId).toBe(MONITOR_ID));
    ctx.seed.session(buildSessionFile({ sessionId: MONITOR_ID, root: seloOps, current: buildRun({ phase: "turn-ended", request: "monitor" }) }));
    await ctx.watch().tick();
    await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
    await vi.waitFor(async () => expect((await state()).events).toEqual([]));

    // Assert
    const [sent] = ctx.resumes;
    expect(sent!.sessionId).toBe(MONITOR_ID);
    expect(sent!.prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
    expect(sent!.prompt).toContain("Analysis requests, oldest first:");
    expect(sent!.prompt).not.toContain("Fix requests, oldest first:");
    expect(sent!.prompt).toContain(`1. Session ${SESSION_ID} · project ledger-api`);
    expect(sent!.prompt).toContain("   Person's note: Le bouton reste gris");
  });
});
