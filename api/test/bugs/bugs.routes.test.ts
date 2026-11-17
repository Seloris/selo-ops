import { readFileSync } from "node:fs";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bugSchema, bugsResponseSchema } from "../../src/features/bugs/bugs.schema.js";
import { BUG_EVENTS_TITLE } from "../../src/features/sessions/sessions.bugmonitor.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildBug, buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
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
      expect(bugsResponseSchema.parse(res.body)).toEqual({ bugs: [], isBugMonitorOn: false, isCliLaunchOn: false });
    });

    it("lists the entries newest first, with the switches' state", async () => {
      // Arrange
      const older = buildBug({ id: "20261116-090000-1", createdAt: "2026-11-16T09:00:00.000Z" });
      const newer = buildBug({ id: "20261117-090000-1", createdAt: "2026-11-17T09:00:00.000Z", project: null });
      seed(older);
      seed(newer);
      await switches(true, false);

      // Act
      const res = await request(ctx.app).get("/v1/bugs").expect(200);

      // Assert
      expect(bugsResponseSchema.parse(res.body)).toEqual({ bugs: [newer, older], isBugMonitorOn: true, isCliLaunchOn: false });
    });

    it("leaves out a file that is not JSON, not an entry, not named after its id, or not a .json", async () => {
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
      expect(bugsResponseSchema.parse(res.body).bugs).toEqual([good]);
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

    it.each([
      ["bug_no_project", { project: null }, true, true],
      ["bug_monitor_off", {}, false, true],
      ["cli_launch_off", {}, true, false],
    ] as const)("answers 422 %s, the bug left open and nothing queued", async (code, overrides, bugMonitor, cliLaunch) => {
      // Arrange
      await switches(bugMonitor, cliLaunch);
      const bug = buildBug(overrides);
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
