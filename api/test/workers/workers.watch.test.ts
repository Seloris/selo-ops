import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun, SessionFile } from "../../src/features/sessions/sessions.export.js";
import { sessionArchives, sessionNames, workerRuns } from "../../src/features/sessions/sessions.table.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { buildProjectFile, buildRun, buildSessionFile, buildStatusFile, rootKeyOf } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID, WORKER_API_URL, WORKER_LOG, WORKER_ROOT } from "../setup.js";

// `worker` BR-02 to BR-07: the « Vérificateur » on the watch's tick, its events, its start, its stop and its fresh session
// per batch (a fake launcher and stopper here, never `claude`).

const slash = (path: string) => path.replace(/\\/g, "/");
const SECOND_WORKER_ID = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

describe("the « Vérificateur » worker", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  let root: string;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    root = slash(ctx.code.repo(WORKER_ROOT));
    ctx.seed.project(buildProjectFile({ root, manifest: { name: "selo-ops" } }));
    ctx.seed.project(buildProjectFile());
  });

  const turnOn = async (seloOps: { cliLaunch?: boolean; workerCheck?: boolean } = { cliLaunch: true, workerCheck: true }) => {
    await request(ctx.app).patch("/v1/settings").send({ seloOps }).expect(200);
  };
  // A session of « ledger-api », whose state the test then moves.
  const seedSession = (phase: ExportRun["phase"], request = "Add the due date") => {
    const file = buildSessionFile({ current: buildRun({ phase, request }) });
    ctx.seed.session(file);
    return file;
  };
  const move = (file: SessionFile, phase: ExportRun["phase"], overrides: Partial<SessionFile> = {}) => {
    const current = { ...file.current!, phase };
    ctx.seed.session({ ...file, current, runs: [current], ...overrides });
  };
  // The worker launched under `id`, as the export then sees it.
  const seedWorker = (phase: ExportRun["phase"], id = LAUNCHED_SESSION_ID, overrides: Partial<SessionFile> = {}) => {
    const file = buildSessionFile({ sessionId: id, root, current: buildRun({ phase, request: "You are the « Vérificateur »" }), ...overrides });
    ctx.seed.session(file);
    return file;
  };
  const storedNames = async () => (await ctx.db.select().from(sessionNames)).map((r) => [r.sessionId, r.name]);
  const storedRuns = async () => (await ctx.db.select().from(workerRuns)).map((r) => r.sessionId);
  const storedEvents = async () => {
    const [row] = await ctx.db.select().from(appSettings).where(eq(appSettings.key, "worker"));
    return (row?.value as { events: { sessionId: string }[] } | undefined)?.events.map((e) => e.sessionId) ?? [];
  };
  // A worker started on a first event and seen in `phase`; the watch past its baseline.
  const startWorker = async (phase: ExportRun["phase"]) => {
    await turnOn();
    const first = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();
    move(first, "job-done");
    await watch.tick();
    expect(ctx.launches).toHaveLength(1);
    seedWorker(phase);
    await watch.tick();
    return watch;
  };

  it("starts the worker in Selo Ops' checkout, auto mode, when a session enters « Job done », the event in its prompt", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.launches).toHaveLength(1);
    const [launch] = ctx.launches;
    expect(launch).toMatchObject({ cwd: root, name: "selo-ops · Worker Vérificateur", isAutoMode: true });
    expect(launch.command).toContain(`Session ${file.sessionId} · project ledger-api · folder C:/code/ledger-api · state « Job done »`);
    expect(launch.command).toContain("Request: Add the due date");
    expect(launch.command).toContain(WORKER_LOG);
    expect(launch.command).toContain(`${WORKER_API_URL}/v1/projects/${rootKeyOf(root)}/sessions`);
    expect(launch.command).toContain("Lesquelles lancer ?");
    expect(await storedEvents()).toEqual([]);
  });

  it("names the worker « Worker Vérificateur » as soon as its launch gives its session id, shown in the sessions list", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();
    const res = await request(ctx.app).get("/v1/sessions").expect(200);

    // Assert
    expect(await storedNames()).toEqual([[LAUNCHED_SESSION_ID, "Worker Vérificateur"]]);
    expect(res.body.sessions.find((s: { id: string }) => s.id === LAUNCHED_SESSION_ID)).toMatchObject({ name: "Worker Vérificateur" });
  });

  it("records the worker's run as soon as its launch gives its session id, flagged in the sessions list, other sessions not (`worker` BR-10)", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();
    seedWorker("working");
    const res = await request(ctx.app).get("/v1/sessions").expect(200);

    // Assert
    expect(await storedRuns()).toEqual([LAUNCHED_SESSION_ID]);
    const flagOf = (id: string) => res.body.sessions.find((s: { id: string }) => s.id === id)?.isWorkerRun;
    expect(flagOf(LAUNCHED_SESSION_ID)).toBe(true);
    expect(flagOf(file.sessionId)).toBe(false);
  });

  it("names no worker whose launch gives no session id", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();
    ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: null }));

    // Act
    move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(await storedNames()).toEqual([]);
    expect(await storedRuns()).toEqual([]);
  });

  it("records at the migration the sessions named « Worker Vérificateur » and the worker's current session, not the others (`worker` BR-10)", async () => {
    // Arrange
    const named = seedWorker("job-done", SECOND_WORKER_ID);
    const renamed = seedSession("job-done");
    const current = seedWorker("working");
    await ctx.db.insert(sessionNames).values([
      { sessionId: named.sessionId, name: "Worker Vérificateur", updatedAt: ctx.clock.now() },
      { sessionId: renamed.sessionId, name: "Mon worker", updatedAt: ctx.clock.now() },
    ]);
    await ctx.db.insert(appSettings).values({ key: "worker", value: { sessionId: current.sessionId, events: [] } });
    const dir = fileURLToPath(new URL("../../drizzle/", import.meta.url));
    const file = readdirSync(dir).find((f) => f.endsWith(".sql") && readFileSync(join(dir, f), "utf8").includes('INSERT INTO "worker_runs"'));
    // The backfill alone: the table already exists.
    const backfill = readFileSync(join(dir, file ?? "missing.sql"), "utf8").split("--> statement-breakpoint").filter((q) => q.includes("INSERT"));

    // Act
    for (const q of backfill) await ctx.db.execute(sql.raw(q));
    const res = await request(ctx.app).get("/v1/sessions").expect(200);

    // Assert
    expect((await storedRuns()).sort()).toEqual([current.sessionId, named.sessionId].sort());
    const flagOf = (id: string) => res.body.sessions.find((s: { id: string }) => s.id === id)?.isWorkerRun;
    expect([flagOf(named.sessionId), flagOf(current.sessionId), flagOf(renamed.sessionId)]).toEqual([true, true, false]);
  });

  it("takes a session « Arrêtée » by an interruption as an event", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "stopped");
    await watch.tick();

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(ctx.launches[0].command).toContain("state « Arrêtée »");
  });

  it("takes no event at its baseline, on a turn end, on Selo Ops' own stop, nor on the worker's own session", async () => {
    // Arrange
    await turnOn();
    seedSession("job-done");
    const turn = seedSession("working");
    const cli = seedSession("working");
    ctx.seed.status(buildStatusFile({ sessionId: cli.sessionId, kind: "bg", entrypoint: "cli", jobId: "bg-7777" }));
    const watch = ctx.watch();
    await watch.tick();
    const [started] = ctx.launches.splice(0);

    // Act
    move(turn, "turn-ended");
    await request(ctx.app).post(`/v1/sessions/${cli.sessionId}/stop`).expect(204);
    await watch.tick();

    // Assert
    expect(started).toBeUndefined();
    expect(ctx.launches).toEqual([]);
  });

  it("starts nothing while « Lancer les sessions en CLI » is off", async () => {
    // Arrange
    await turnOn({ workerCheck: true });
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.launches).toEqual([]);
    expect(await storedEvents()).toEqual([]);
  });

  it("queues events while the worker works, then sends them together, oldest first, in a fresh session once its batch is handled", async () => {
    // Arrange
    const watch = await startWorker("working");
    const a = seedSession("working", "First");
    const b = seedSession("working", "Second");
    await watch.tick();
    ctx.answerLaunch(() => Promise.resolve({ id: "bg-9999", sessionId: SECOND_WORKER_ID }));

    // Act
    move(a, "job-done");
    await watch.tick();
    move(b, "job-done");
    await watch.tick();
    const queued = await storedEvents();
    seedWorker("turn-ended");
    await watch.tick();

    // Assert
    expect(queued).toEqual([a.sessionId, b.sessionId]);
    expect(ctx.stops).toEqual(["bg-1234"]);
    expect((await ctx.db.select().from(sessionArchives)).map((r) => r.sessionId)).toEqual([LAUNCHED_SESSION_ID]);
    expect(ctx.launches).toHaveLength(2);
    const prompt = ctx.launches[1].command;
    expect(prompt.indexOf(a.sessionId)).toBeLessThan(prompt.indexOf(b.sessionId));
    expect(prompt).toContain("You are the « Vérificateur »");
    expect(prompt).toContain(WORKER_LOG);
    expect(await storedEvents()).toEqual([]);
    // `worker` BR-09: the fresh worker named too, the archived one keeping its name.
    expect((await storedNames()).sort()).toEqual(
      [
        [LAUNCHED_SESSION_ID, "Worker Vérificateur"],
        [SECOND_WORKER_ID, "Worker Vérificateur"],
      ].sort(),
    );
  });

  it("takes a session that ends its job and its process within one tick as an event", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();

    // Act
    move(file, "job-done", { status: "ended" });
    await watch.tick();

    // Assert
    expect(ctx.launches).toHaveLength(1);
    expect(ctx.launches[0].command).toContain(file.sessionId);
  });

  it("tries a failed start again a minute later, never before, the events kept", async () => {
    // Arrange
    await turnOn();
    const file = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();
    ctx.answerLaunch(() => Promise.reject(new Error("no claude")));

    // Act
    move(file, "job-done");
    await watch.tick();
    const kept = await storedEvents();
    ctx.answerLaunch(() => Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID }));
    ctx.clock.set("2026-01-01T00:00:30.000Z");
    await watch.tick();
    const before = ctx.launches.length;
    ctx.clock.set("2026-01-01T00:01:01.000Z");
    await watch.tick();

    // Assert
    expect(kept).toEqual([file.sessionId]);
    expect(before).toBe(1);
    expect(ctx.launches).toHaveLength(2);
    expect(await storedEvents()).toEqual([]);
  });

  it("starts no second worker while the first one is missing from a single read", async () => {
    // Arrange
    await turnOn();
    const first = seedSession("working");
    const second = seedSession("working");
    const watch = ctx.watch();
    await watch.tick();
    // No job id: no launch row, so the worker is in no list until the export sees it.
    ctx.answerLaunch(() => Promise.resolve({ id: null, sessionId: LAUNCHED_SESSION_ID }));
    move(first, "job-done");
    await watch.tick();

    // Act
    move(second, "job-done");
    await watch.tick();
    const afterOneMiss = ctx.launches.length;
    await watch.tick();

    // Assert
    expect(afterOneMiss).toBe(1);
    expect(ctx.launches).toHaveLength(2);
  });

  it("leaves the events that do not fit in one prompt for the next batch", async () => {
    // Arrange
    await turnOn();
    const files = Array.from({ length: 60 }, () => seedSession("working", "z".repeat(400)));
    const watch = ctx.watch();
    await watch.tick();

    // Act
    for (const file of files) move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.launches).toHaveLength(1);
    const left = await storedEvents();
    expect(left.length).toBeGreaterThan(0);
    expect(left).toEqual(files.slice(60 - left.length).map((f) => f.sessionId));
    expect(ctx.launches[0].command).not.toContain(left[0]);
  });

  it("neither stops nor sends a batch while the worker's question waits", async () => {
    // Arrange
    const watch = await startWorker("awaiting-answer");
    const file = seedSession("working");
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();
    await watch.tick();

    // Assert
    expect(ctx.stops).toEqual([]);
    expect(ctx.launches).toHaveLength(1);
    expect(await storedEvents()).toEqual([file.sessionId]);
  });

  it.each([
    ["closed", () => seedWorker("working", LAUNCHED_SESSION_ID, { status: "ended" })],
    ["stopped", () => seedWorker("stopped")],
  ])("starts a new worker when the last one is %s", async (_case, end) => {
    // Arrange
    const watch = await startWorker("working");
    end();
    const file = seedSession("working");
    await watch.tick();

    // Act
    move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.stops).toEqual([]);
    expect(ctx.launches).toHaveLength(2);
  });

  it("starts a new worker when the last one is archived", async () => {
    // Arrange
    const watch = await startWorker("working");
    await request(ctx.app).put(`/v1/sessions/${LAUNCHED_SESSION_ID}/archive`).expect(204);
    const file = seedSession("working");
    await watch.tick();
    ctx.stops.splice(0);

    // Act
    move(file, "job-done");
    await watch.tick();

    // Assert
    expect(ctx.stops).toEqual([]);
    expect(ctx.launches).toHaveLength(2);
  });

  it.each([["cliLaunch"], ["workerCheck"]])("stops the worker once %s goes off", async (key) => {
    // Arrange
    const watch = await startWorker("working");

    // Act
    await turnOn({ [key]: false });
    await watch.tick();
    await watch.tick();

    // Assert
    expect(ctx.stops).toEqual(["bg-1234"]);
  });

  it("pushes the worker's « Attend ta réponse » to every device whatever the bell checks", async () => {
    // Arrange
    await request(ctx.app)
      .post("/v1/push/devices")
      .send({ endpoint: "https://push.example.com/send/phone", expirationTime: null, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } })
      .expect(204);
    const watch = await startWorker("working");

    // Act
    seedWorker("awaiting-answer");
    await watch.tick();

    // Assert
    expect(ctx.pushes.map((p) => p.payload.title)).toEqual(["Attend ta réponse · selo-ops"]);
  });
});
