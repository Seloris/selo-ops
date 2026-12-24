import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ExportRun } from "../../src/features/sessions/sessions.export.js";
import { createSessionOrchestratorRepository } from "../../src/features/sessions/sessions.repository.js";
import { appSettings } from "../../src/features/settings/settings.table.js";
import { sessionSteps } from "../../src/features/tickets/tickets.table.js";
import { buildProjectFile, buildRun, buildSessionFile, rootKeyOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// The list the polls of one page share for 1 s, as in the server (`shared/reads.ts`); every other test shares nothing.

const DEV = "a1111111-1111-4111-8111-111111111111";
const AGENT = "b2222222-2222-4222-8222-222222222222";

describe("the list shared by the polls", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext({ sharedReadsMs: 1000 });
  });

  beforeEach(async () => {
    await ctx.reset();
    // The test before this one ended at the same instant.
    await request(ctx.app).post("/v1/notifications/read").expect(204);
  });

  const move = (phase: ExportRun["phase"], root?: string) =>
    ctx.seed.session(buildSessionFile({ sessionId: DEV, ...(root === undefined ? {} : { root }), current: buildRun({ id: "run-dev", phase }) }));
  const listed = async () => ((await request(ctx.app).get("/v1/sessions").expect(200)).body as { sessions: { id: string; state: string; isArchived: boolean }[] }).sessions;
  const states = async () => (await listed()).map((s) => s.state);

  it("gives a session's move to the polls once 1 s has passed, its detail read with the list", async () => {
    move("working");
    const first = await states();
    move("job-done");
    const same = await states();
    const detail = (await request(ctx.app).get(`/v1/sessions/${DEV}`).expect(200)).body as { state: string };
    ctx.clock.set("2026-01-01T00:00:01.000Z");

    expect([first, same, detail.state, await states()]).toEqual([["working"], ["working"], "working", ["job-done"]]);
  });

  it("shows an action's effect in the next poll", async () => {
    move("job-done");
    const before = await listed();

    await request(ctx.app).put(`/v1/sessions/${DEV}/archive`).expect(204);

    expect([before[0]?.isArchived, (await listed())[0]?.isArchived]).toEqual([false, true]);
  });

  it("never gives the watch what the polls share", async () => {
    await request(ctx.app).post("/v1/push/devices").send({ endpoint: "https://push.example.com/send/phone", expirationTime: null, keys: { p256dh: "key", auth: "auth" } }).expect(204);
    await request(ctx.app).put("/v1/notify").send({ states: ["awaiting-answer"], flagged: [], notify: [] }).expect(200);
    move("working");
    const watch = ctx.watch();
    await watch.tick();
    await states();

    move("awaiting-answer");
    await watch.tick();

    expect([await states(), ctx.pushes.length]).toEqual([["working"], 1]);
  });

  it.each([
    ["a project's tickets", (id: string) => request(ctx.app).get(`/v1/projects/${id}/tickets`)],
    ["a dev agent's landings", () => request(ctx.app).get("/v1/agent-tools/list_landings").set("X-Selo-Session-Id", AGENT)],
  ])("reads %s fresh, so that no step is saved from a run read a moment ago", async (_, get) => {
    const root = ctx.code.repo("ledger-api").replace(/\\/g, "/");
    ctx.seed.project(buildProjectFile({ root }));
    mkdirSync(join(root, ".planning"), { recursive: true });
    const at = "2025-12-31T23:00:00.000Z";
    await ctx.db.insert(appSettings).values({ key: "devAgents", value: { [rootKeyOf(root)]: { sessionId: AGENT, predecessors: [] } } });
    await createSessionOrchestratorRepository(ctx.db).save({ sessionId: AGENT, request: "agent", launchedAt: ctx.clock.now() });
    const ticket = { id: 1, type: "dev", status: "in_progress", isStatusManual: false, title: "Export", fields: {}, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: at, handedAt: at, sessionId: DEV, landed: null, researchSessionId: null, history: [{ at, kind: "launched", from: "new", to: "in_progress" }, { at, kind: "session", from: null, to: DEV }] };
    writeFileSync(join(root, ".planning", "tickets.json"), JSON.stringify({ next: 2, tickets: [ticket] }));
    const run = (id: string) => ctx.seed.session(buildSessionFile({ sessionId: DEV, root, current: buildRun({ id, phase: "working", flow: "fastlane", skill: "fastlane" }) }));
    run("run-1");
    await states();

    run("run-2");
    await get(rootKeyOf(root)).expect(200);

    expect(await ctx.db.select().from(sessionSteps)).toEqual([expect.objectContaining({ sessionId: DEV, runId: "run-2" })]);
  });
});
