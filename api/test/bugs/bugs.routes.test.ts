import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bugSchema, bugsResponseSchema } from "../../src/features/bugs/bugs.schema.js";
import { BUG_EVENTS_TITLE } from "../../src/features/sessions/sessions.bugmonitor.js";
import { sessionParents } from "../../src/features/sessions/sessions.table.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { LaunchError } from "../../src/features/launches/launches.launcher.js";
import { buildBug, buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext, LAUNCHED_SESSION_ID } from "../setup.js";

// `bugs` FR-01, FR-03, `bug-monitor` BR-06, BR-07: the monitor's bug list (a temporary folder) and a bug sent to it,
// queued with its events (a fake launcher here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
type State = { sessionId: string | null; events: Record<string, unknown>[] };

describe("bugs", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ replyStopPoll: { intervalMs: 10, attempts: 5 } });
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const switches = (bugMonitor: boolean, cliLaunch: boolean) => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch, bugMonitor } }).expect(200);
  const seed = (bug: ReturnType<typeof buildBug>, extra: Record<string, unknown> = {}) => ctx.bugs.write(`${bug.id}.json`, { ...bug, ...extra });
  const state = async (): Promise<State> => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugMonitorState"));
    return (row?.value ?? { sessionId: null, events: [] }) as State;
  };
  const send = (id: string) => request(ctx.app).post(`/v1/bugs/${id}/send`);

  describe("GET /v1/bugs", () => {
    it("is empty when the folder is missing, with both switches off", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/bugs").expect(200);

      // Assert
      expect(bugsResponseSchema.parse(res.body)).toEqual({ bugs: [], skippedFiles: [], isBugMonitorOn: false, isCliLaunchOn: false, seloOpsProject: null });
    });

    it("answers 503 with the folder when the bug list's folder exists but cannot be read", async () => {
      // Arrange: a file where the folder should be.
      writeFileSync(ctx.bugs.dir, "not a folder");

      // Act
      const res = await request(ctx.app).get("/v1/bugs").expect(503);

      // Assert
      expect(res.body.code).toBe("bugs_unreadable");
      expect(res.body.detail).toBe(ctx.bugs.dir);
    });

    it("lists the entries newest first, with the switches' state and Selo Ops' own project", async () => {
      // Arrange
      const older = buildBug({ id: "20261116-090000-1", createdAt: "2026-11-16T09:00:00.000Z" });
      const newer = buildBug({ id: "20261117-090000-1", createdAt: "2026-11-17T09:00:00.000Z", project: null });
      seed(older);
      seed(newer);
      await switches(true, false);
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));

      // Act
      const res = await request(ctx.app).get("/v1/bugs").expect(200);

      // Assert
      const body = bugsResponseSchema.parse(res.body);
      expect(body).toEqual({
        bugs: [{ ...newer, fixSession: null }, { ...older, fixSession: null }],
        skippedFiles: [],
        isBugMonitorOn: true,
        isCliLaunchOn: false,
        seloOpsProject: { id: rootKeyOf(seloOps), folder: expect.any(String) as unknown },
      });
      expect(slash(body.seloOpsProject!.folder)).toBe(seloOps);
    });

    it("leaves out and names a file that is not JSON, not an entry, or not named after its id, and ignores what is not a .json", async () => {
      // Arrange
      const good = buildBug({ id: "20261117-090000-1" });
      seed(good);
      ctx.bugs.write("20261117-090000-2.json", "{ not json");
      ctx.bugs.write("20261117-090000-3.json", { ...buildBug({ id: "20261117-090000-3" }), status: "pending" });
      ctx.bugs.write("20261117-090000-4.json", buildBug({ id: "20261117-090000-5" }));
      ctx.bugs.write("20261117-090000-6.txt", buildBug({ id: "20261117-090000-6" }));
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act
      const res = await request(ctx.app).get("/v1/bugs").expect(200);
      error.mockRestore();

      // Assert
      const body = bugsResponseSchema.parse(res.body);
      expect(body.bugs).toEqual([{ ...good, fixSession: null }]);
      expect(body.skippedFiles).toEqual(["20261117-090000-2.json", "20261117-090000-3.json", "20261117-090000-4.json"]);
    });
  });

  describe("PATCH /v1/bugs/{id}", () => {
    const setStatus = (id: string, body: object) => request(ctx.app).patch(`/v1/bugs/${id}`).send(body);

    it("rewrites only the status and the date of last change, keeping unknown keys, reopening included", async () => {
      // Arrange
      const bug = buildBug({ status: "launched" });
      seed(bug, { severity: "high" });
      ctx.clock.set(new Date("2026-11-17T12:00:00.000Z"));

      // Act
      const fixed = await setStatus(bug.id, { status: "fixed" }).expect(200);
      ctx.clock.set(new Date("2026-11-17T13:00:00.000Z"));
      await setStatus(bug.id, { status: "open" }).expect(200);

      // Assert
      expect(bugSchema.parse(fixed.body)).toEqual({ ...bug, status: "fixed", updatedAt: "2026-11-17T12:00:00.000Z" });
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual({ ...bug, status: "open", updatedAt: "2026-11-17T13:00:00.000Z", severity: "high" });
      expect(ctx.bugs.names()).toEqual([`${bug.id}.json`]);
    });

    it("refuses an unknown status or an id that is not a bug id, and answers 404 for a bug not in the list", async () => {
      // Arrange
      const bug = buildBug();
      seed(bug);

      // Act, Assert
      expect((await setStatus(bug.id, { status: "pending" }).expect(400)).body.code).toBe("validation_failed");
      expect((await setStatus(bug.id, { status: "fixed", extra: 1 }).expect(400)).body.code).toBe("validation_failed");
      expect((await setStatus("abc", { status: "fixed" }).expect(400)).body.code).toBe("validation_failed");
      expect((await setStatus("20261117-090000-9", { status: "fixed" }).expect(404)).body.code).toBe("not_found");
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual(bug);
    });
  });

  // `bugs` FR-08: the bug list's folder opened on this machine, never a path from the request.
  describe("POST /v1/bugs/open-folder", () => {
    it("opens the bug list's folder", async () => {
      // Arrange
      seed(buildBug());

      // Act
      await request(ctx.app).post("/v1/bugs/open-folder").expect(204);

      // Assert
      expect(ctx.bugs.opened).toEqual([resolve(ctx.bugs.dir)]);
    });

    it("answers 409 while the folder does not exist, and opens nothing", async () => {
      // Act
      const res = await request(ctx.app).post("/v1/bugs/open-folder").expect(409);

      // Assert
      expect(res.body.code).toBe("bugs_folder_missing");
      expect(ctx.bugs.opened).toEqual([]);
    });

    it("answers 502 when the file explorer cannot be started", async () => {
      // Arrange
      seed(buildBug());
      ctx.bugs.answerOpen(new Error("spawn explorer.exe ENOENT"));

      // Act
      const res = await request(ctx.app).post("/v1/bugs/open-folder").expect(502);

      // Assert
      expect(res.body.code).toBe("bugs_folder_open_failed");
    });
  });

  // `bugs` FR-09, `bug-monitor` BR-09: a bug deleted for good, its file and its fix session alike.
  describe("DELETE /v1/bugs/{id}", () => {
    it("removes the bug's file and the fix session kept for it, whatever its status", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      const other = buildBug({ id: "20261117-090000-2", status: "fixed" });
      seed(bug);
      seed(other);
      const root = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root, manifest: { name: "selo-ops" } }));
      await request(ctx.app).patch("/v1/settings").send({ seloOps: { sessionModel: "haiku" } }).expect(200);
      await request(ctx.app).put(`/v1/projects/${rootKeyOf(root)}/agents/bugMonitor`).send({ model: "sonnet" }).expect(204);
      await request(ctx.app).post(`/v1/projects/${rootKeyOf(root)}/sessions`).send({ folder: root, command: "/selo-flow:pilot Corrige le bug", title: "Corrige le bug", isAutoMode: true, bugId: bug.id }).expect(201);
      const [kept] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugFixSessions"));
      expect(kept?.value).toHaveProperty(bug.id);
      // `session` BR-50: a bug's fix takes « Modèle des sessions », never the monitor's own.
      expect(ctx.launches.at(-1)?.model).toBe("haiku");

      // Act
      await request(ctx.app).delete(`/v1/bugs/${bug.id}`).expect(204);
      await request(ctx.app).delete(`/v1/bugs/${other.id}`).expect(204);

      // Assert
      expect(ctx.bugs.names()).toEqual([]);
      const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "bugFixSessions"));
      expect(row?.value ?? {}).toEqual({});
    });

    it("refuses an id that is not a bug id, and answers 404 for a bug not in the list", async () => {
      // Arrange
      const bug = buildBug();
      seed(bug);

      // Act, Assert
      expect((await request(ctx.app).delete("/v1/bugs/abc").expect(400)).body.code).toBe("validation_failed");
      expect((await request(ctx.app).delete("/v1/bugs/20261117-090000-9").expect(404)).body.code).toBe("not_found");
      expect(ctx.bugs.names()).toEqual([`${bug.id}.json`]);
    });
  });

  describe("POST /v1/projects/{id}/sessions with a bug", () => {
    const seedSeloOps = () => {
      const root = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root, manifest: { name: "selo-ops" } }));
      return { root, id: rootKeyOf(root) };
    };
    const launchFix = (bugId: string) => {
      const { root, id } = seedSeloOps();
      return request(ctx.app).post(`/v1/projects/${id}/sessions`).send({ folder: root, command: "/selo-flow:pilot Corrige le bug", title: "Corrige le bug", isAutoMode: true, bugId });
    };

    it("sets the bug « lancé » once its fix session started, and keeps that session", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      ctx.clock.set(new Date("2026-11-17T12:00:00.000Z"));

      // Act
      await launchFix(bug.id).expect(201);

      // Assert
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual({ ...bug, status: "launched", updatedAt: "2026-11-17T12:00:00.000Z" });
      const [listed] = bugsResponseSchema.parse((await request(ctx.app).get("/v1/bugs").expect(200)).body).bugs;
      expect(listed!.fixSession).toEqual({ sessionId: LAUNCHED_SESSION_ID, title: "Corrige le bug", launchedAt: "2026-11-17T12:00:00.000Z" });
    });

    it("starts the fix under the recorded bug monitor when the launch names no parent (`bug-monitor` BR-07)", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      const monitorId = "0b6c2f1e-7d4a-4c39-9a5e-3f8d1c2b4e70";
      await createAppSettingsRepository(ctx.db).write("bugMonitorState", { sessionId: monitorId, events: [] });

      // Act
      await launchFix(bug.id).expect(201);

      // Assert
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId, p.how])).toEqual([[LAUNCHED_SESSION_ID, monitorId, "named"]]);
    });

    it("starts the fix with no parent while no bug monitor is recorded", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);

      // Act
      await launchFix(bug.id).expect(201);

      // Assert
      expect(await ctx.db.select().from(sessionParents)).toEqual([]);
    });

    it("sets the bug « lancé » and links the fix to the parent it names, as an analysis session's « Oui » does (`bug-monitor` BR-08)", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      const { root, id } = seedSeloOps();
      const monitorId = "0b6c2f1e-7d4a-4c39-9a5e-3f8d1c2b4e70";
      // Another monitor recorded: the parent the launch names wins over it.
      await createAppSettingsRepository(ctx.db).write("bugMonitorState", { sessionId: "6a2d9c4e-1b3f-4e58-8c7a-0d9e2f4b6a81", events: [] });

      // Act
      await request(ctx.app)
        .post(`/v1/projects/${id}/sessions`)
        .send({ folder: root, command: "/selo-flow:pilot Corrige le bug --fastlane --worktree --autonomous", title: "Corrige le bug", isAutoMode: true, bugId: bug.id, parentSessionId: monitorId })
        .expect(201);

      // Assert
      expect(ctx.bugs.read(`${bug.id}.json`)).toMatchObject({ status: "launched" });
      expect((await ctx.db.select().from(sessionParents)).map((p) => [p.sessionId, p.parentId, p.how])).toEqual([[LAUNCHED_SESSION_ID, monitorId, "named"]]);
      const [listed] = bugsResponseSchema.parse((await request(ctx.app).get("/v1/bugs").expect(200)).body).bugs;
      expect(listed!.fixSession?.sessionId).toBe(LAUNCHED_SESSION_ID);
    });

    it("leaves the bug as it was when the launch fails", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      ctx.answerLaunch(() => Promise.reject(new LaunchError("launch-failed", "Not logged in")));

      // Act
      await launchFix(bug.id).expect(502);

      // Assert
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual(bug);
      expect(bugsResponseSchema.parse((await request(ctx.app).get("/v1/bugs").expect(200)).body).bugs[0]!.fixSession).toBeNull();
    });

    it("starts no session for a bug not in the list or no longer open", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug({ status: "fixed" });
      seed(bug);

      // Act, Assert
      expect((await launchFix("20261117-090000-9").expect(404)).body.code).toBe("not_found");
      expect((await launchFix(bug.id).expect(409)).body.code).toBe("bug_not_open");
      expect(ctx.launches).toEqual([]);
    });

    it("starts no session for a bug's fix in another project than Selo Ops' own", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      seedSeloOps();
      const other = slash(ctx.code.repo("ledger-api"));
      ctx.seed.project(buildProjectFile({ root: other, manifest: { name: "ledger-api" } }));

      // Act
      const res = await request(ctx.app).post(`/v1/projects/${rootKeyOf(other)}/sessions`).send({ folder: other, command: "Corrige", title: "Corrige", isAutoMode: true, bugId: bug.id }).expect(422);

      // Assert
      expect(res.body.code).toBe("bug_fix_elsewhere");
      expect(ctx.launches).toEqual([]);
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual(bug);
    });

    it("forgets the fix session once the person sets the bug's status by hand", async () => {
      // Arrange
      await switches(false, true);
      const bug = buildBug();
      seed(bug);
      await launchFix(bug.id).expect(201);

      // Act
      await request(ctx.app).patch(`/v1/bugs/${bug.id}`).send({ status: "open" }).expect(200);

      // Assert
      expect(bugsResponseSchema.parse((await request(ctx.app).get("/v1/bugs").expect(200)).body).bugs[0]!.fixSession).toBeNull();
    });
  });

  describe("POST /v1/bugs/{id}/send", () => {
    it("refuses an id that is not a bug id", async () => {
      // Act, Assert
      expect((await send("..%2F..%2Fsecret").expect(400)).body.code).toBe("validation_failed");
      expect((await send("abc").expect(400)).body.code).toBe("validation_failed");
    });

    it("answers 404 for a bug not in the list, or whose file is unreadable", async () => {
      // Arrange
      await switches(true, true);
      ctx.bugs.write("20261117-090000-2.json", "{ not json");
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

      // Act, Assert
      expect((await send("20261117-090000-1").expect(404)).body.code).toBe("not_found");
      expect((await send("20261117-090000-2").expect(404)).body.code).toBe("not_found");
      error.mockRestore();
    });

    it("answers 409 for a bug that is not open", async () => {
      // Arrange
      await switches(true, true);
      const bug = buildBug({ status: "launched" });
      seed(bug);

      // Act, Assert
      expect((await send(bug.id).expect(409)).body.code).toBe("bug_not_open");
    });

    it("sends a bug that has no project", async () => {
      // Arrange
      await switches(true, true);
      const bug = buildBug({ project: null });
      seed(bug);

      // Act
      const res = await send(bug.id).expect(200);

      // Assert
      expect(bugSchema.parse(res.body).status).toBe("launched");
      expect((await state()).events).toEqual([expect.objectContaining({ kind: "fix", bugId: bug.id })]);
    });

    it.each([
      ["bug_monitor_off", false, true],
      ["cli_launch_off", true, false],
    ] as const)("answers 422 %s, the bug left open and nothing queued", async (code, bugMonitor, cliLaunch) => {
      // Arrange
      await switches(bugMonitor, cliLaunch);
      const bug = buildBug();
      seed(bug);

      // Act
      const res = await send(bug.id).expect(422);

      // Assert
      expect(res.body.code).toBe(code);
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual(bug);
      expect((await state()).events).toEqual([]);
    });

    it("rewrites the file with its status and date only, keeping unknown keys, and queues the fix request", async () => {
      // Arrange
      await switches(true, true);
      const bug = buildBug();
      seed(bug, { severity: "high" });
      ctx.clock.set(new Date("2026-11-17T12:00:00.000Z"));

      // Act
      const res = await send(bug.id).expect(200);

      // Assert
      const launched = { ...bug, status: "launched", updatedAt: "2026-11-17T12:00:00.000Z" };
      expect(bugSchema.parse(res.body)).toEqual(launched);
      expect(ctx.bugs.read(`${bug.id}.json`)).toEqual({ ...launched, severity: "high" });
      expect(ctx.bugs.names()).toEqual([`${bug.id}.json`]);
      expect((await state()).events).toEqual([{ kind: "fix", bugId: bug.id, file: expect.stringContaining(`${bug.id}.json`) as unknown }]);
      expect((await send(bug.id).expect(409)).body.code).toBe("bug_not_open");
    });

    it("restores the file byte for byte and queues nothing when the queue's write fails", async () => {
      // Arrange: the database refuses any write of the monitor's state.
      await switches(true, true);
      const bug = buildBug();
      const text = `${JSON.stringify({ ...bug, severity: "high" }, null, 4)}\n`;
      ctx.bugs.write(`${bug.id}.json`, text);
      await ctx.db.execute(sql`create function refuse_bug_state() returns trigger language plpgsql as $$ begin raise exception 'refused'; end $$`);
      await ctx.db.execute(sql`create trigger refuse_bug_state before insert or update on app_settings for each row when (new.key = 'bugMonitorState') execute function refuse_bug_state()`);
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

      try {
        // Act
        const res = await send(bug.id);

        // Assert
        expect(res.status).toBe(500);
        expect(readFileSync(join(ctx.bugs.dir, `${bug.id}.json`), "utf8")).toBe(text);
        expect(ctx.bugs.names()).toEqual([`${bug.id}.json`]);
        expect((await state()).events).toEqual([]);
      } finally {
        error.mockRestore();
        await ctx.db.execute(sql`drop trigger refuse_bug_state on app_settings`);
        await ctx.db.execute(sql`drop function refuse_bug_state()`);
      }
    });

    it("keeps the monitor recorded and its events of before when it queues a request", async () => {
      // Arrange
      await switches(true, true);
      const before = { sessionId: "4f0d", project: "ledger-api", folder: "C:/code/ledger-api", request: "Ajoute un tag", recap: null };
      await createAppSettingsRepository(ctx.db).write("bugMonitorState", { sessionId: LAUNCHED_SESSION_ID, events: [before] });
      const bug = buildBug();
      seed(bug);

      // Act
      await send(bug.id).expect(200);

      // Assert
      const after = await state();
      expect(after.sessionId).toBe(LAUNCHED_SESSION_ID);
      expect(after.events).toEqual([before, expect.objectContaining({ kind: "fix", bugId: bug.id })]);
    });

    it("hands a queued request to a new monitor, kept across a restart, in the prompt of its events", async () => {
      // Arrange
      const seloOps = slash(ctx.code.repo(BUG_MONITOR_ROOT));
      ctx.seed.project(buildProjectFile({ root: seloOps, manifest: { name: "selo-ops" } }));
      await switches(true, true);
      const bug = buildBug();
      seed(bug);
      await send(bug.id).expect(200);

      // Act: a new watch starts the monitor, which the export then lists with its turn ended.
      await ctx.watch().tick();
      await vi.waitFor(async () => expect((await state()).sessionId).toBe(LAUNCHED_SESSION_ID));
      ctx.seed.session(buildSessionFile({ sessionId: LAUNCHED_SESSION_ID, root: seloOps, current: buildRun({ phase: "turn-ended", request: "monitor" }) }));
      await ctx.watch().tick();
      await vi.waitFor(() => expect(ctx.resumes).toHaveLength(1));
      await vi.waitFor(async () => expect((await state()).events).toEqual([]));

      // Assert
      const [sent] = ctx.resumes;
      expect(sent!.sessionId).toBe(LAUNCHED_SESSION_ID);
      expect(sent!.prompt.startsWith(`${BUG_EVENTS_TITLE}\n`)).toBe(true);
      expect(sent!.prompt).toContain("Fix requests, oldest first:");
      expect(sent!.prompt).toContain(`1. Bug ${bug.id}`);
    });
  });
});
