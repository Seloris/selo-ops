import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionsResponseSchema } from "../../src/features/sessions/sessions.schema.js";
import { createWorkerService } from "../../src/features/workers/workers.service.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { createTestContext, LAUNCHED_SESSION_ID, WORKER_API_URL, WORKER_LOG, WORKER_ROOT } from "../setup.js";

// `worker` BR-09, BR-10: a name or run save that fails never fails the worker's launch (a store that rejects, the rest faked).

describe("the « Vérificateur » worker's name", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the launch and the saved state when its name and run saves fail", async () => {
    // Arrange
    const file = buildSessionFile({ current: buildRun({ phase: "job-done" }) });
    ctx.seed.session(file);
    const list = sessionsResponseSchema.parse((await request(ctx.app).get("/v1/sessions").expect(200)).body);
    const stored = new Map<string, unknown>();
    const launch = vi.fn(() => Promise.resolve({ id: "bg-1234", sessionId: LAUNCHED_SESSION_ID, name: "selo-ops · Worker Vérificateur", folder: WORKER_ROOT }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const worker = createWorkerService({
      appSettings: {
        read: (key) => Promise.resolve(stored.get(key)),
        write: (key, value) => Promise.resolve(void stored.set(key, value)),
        isCliLaunch: () => Promise.resolve(true),
        isWorkerCheck: () => Promise.resolve(true),
      },
      sessions: { stop: () => Promise.resolve(), archive: () => Promise.resolve(), transcriptOf: () => Promise.resolve(null) },
      projects: { projectIdOf: () => "selo-ops" },
      launches: { launch },
      names: { save: () => Promise.reject(new Error("database locked")) },
      runs: { save: () => Promise.reject(new Error("database busy")) },
      opsDir: "ops",
      config: { root: WORKER_ROOT, apiUrl: WORKER_API_URL, logFile: WORKER_LOG },
      clock: ctx.clock,
    }).watch();

    // Act
    await worker.tick(list, list.sessions);

    // Assert
    expect(launch).toHaveBeenCalledTimes(1);
    expect(stored.get("worker")).toEqual({ sessionId: LAUNCHED_SESSION_ID, events: [] });
    expect(worker.sessionId()).toBe(LAUNCHED_SESSION_ID);
    expect(error).toHaveBeenCalledWith("worker not named:", "database locked");
    expect(error).toHaveBeenCalledWith("worker run not recorded:", "database busy");
  });
});
