import { LAUNCH_FAILED, LAUNCH_MERGED, LAUNCH_OPEN } from "../../src/seed/demo.guided.js";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { demoApp } from "./demo.fixture.js";

// Each test writes, so each seeds a fresh demo, its real repositories included (git processes): slower than a route test.
describe("the sessions of the demo, acted on", { timeout: 30_000 }, () => {
  // `session` BR-109, BR-110, sessions-live FR-245, FR-246: the launched reviews the browser test reads.
  it("offers a guided review on a work not merged, on a merged one and on a failed one, each prepared without Claude Code", async () => {
    // Arrange
    const app = await demoApp();
    const read = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions;
    const pick = (sessions: Awaited<ReturnType<typeof read>>, id: string) => sessions.find((s) => s.id === id)!;
    const offered = await read();

    // Act
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const enabled = await read();
    for (const id of [LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED]) await request(app).put(`/v1/sessions/${id}/launched-review`).send({ runId: pick(enabled, id).runId }).expect(202);
    const ready = async (id: string) => pick(await read(), id);

    // Assert
    expect([LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED].map((id) => pick(offered, id).guidedLaunch)).toEqual([{ block: "cli_off" }, { block: "cli_off" }, { block: "cli_off" }]);
    expect(pick(offered, LAUNCH_FAILED).launchedReview).toMatchObject({ state: "failed", failure: "timeout", isMerged: true });
    expect([LAUNCH_OPEN, LAUNCH_MERGED, LAUNCH_FAILED].map((id) => pick(enabled, id).guidedLaunch)).toEqual([{ block: null }, { block: null }, { block: null }]);
    await vi.waitFor(async () => {
      expect((await ready(LAUNCH_OPEN)).launchedReview).toMatchObject({ state: "ready", isMerged: false, fileCount: 3 });
      expect((await ready(LAUNCH_MERGED)).launchedReview).toMatchObject({ state: "ready", isMerged: true, fileCount: 1 });
      expect((await ready(LAUNCH_FAILED)).launchedReview).toMatchObject({ state: "ready", isMerged: true, fileCount: 1 });
    }, { timeout: 20_000, interval: 200 });
    expect((await ready(LAUNCH_MERGED)).guidedReview?.files).toMatchObject([{ path: "web/src/features/catalog/ui/SortMenu.tsx", kind: "changed", line: "Ajoute le tri par nouveauté, choisi par défaut." }]);
  });

  it("holds the phone mode on and every kind of wait the browser test answers, a second answer refused", async () => {
    // Arrange
    const app = await demoApp();

    // Act
    const remote = await request(app).get("/v1/remote");
    const { sessions } = sessionsListSchema.parse((await request(app).get("/v1/sessions")).body);
    const waits = sessions.flatMap((s) => s.waits);

    // Assert
    expect(remote.body).toMatchObject({ phone: true });
    const held = waits.filter((w) => w.isWaiting);
    expect(held.map((w) => w.kind).sort()).toEqual(["permission", "permission", "question", "question", "question"]);
    expect(held.some((w) => w.questions?.some((q) => q.multiSelect))).toBe(true);
    expect(held.some((w) => w.agentId !== null)).toBe(true);
    const readOnly = waits.filter((w) => !w.isWaiting);
    expect(readOnly.map((w) => [w.kind, w.waitUntil === null])).toEqual(expect.arrayContaining([["permission", true], ["question", true], ["question", false]]));
    const single = held.find((w) => w.questions?.length === 1);
    const session = sessions.find((s) => s.waits.includes(single!));
    const body = { answers: { [single!.questions![0]!.question]: single!.questions![0]!.options[0]!.label } };
    expect((await request(app).post(`/v1/sessions/${session!.id}/waits/${single!.stamp}/answer`).send(body)).status).toBe(204);
    expect((await request(app).post(`/v1/sessions/${session!.id}/waits/${single!.stamp}/answer`).send(body)).status).toBe(409);
  });

  it("shows a session waiting for the quota's reset once the CLI mode is on, « Arrêtée » when its resume is given up (sessions-live FR-254)", async () => {
    // Arrange
    const app = await demoApp();
    const read = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions.find((s) => s.error === "rate_limit")!;
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);

    // Act
    const waiting = await read();
    await request(app).delete(`/v1/sessions/${waiting.id}/quota-wait`).expect(204);

    // Assert
    expect(waiting).toMatchObject({ state: "working", quotaWait: { resetsAt: expect.any(String) } });
    expect(await read()).toMatchObject({ state: "stopped", quotaWait: null });
  });

  it("cuts the turn of the working background session, or sends it a message now (sessions-live FR-151, FR-236)", async () => {
    // Arrange
    const id = "5c8a2e47-1f9d-4b36-a0e5-7d3b9c1f6a82";
    const app = await demoApp();
    await request(app).patch("/v1/settings").send({ seloOps: { cliLaunch: true } }).expect(200);
    const read = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions")).body).sessions.find((s) => s.id === id);
    const before = await read();

    // Act
    await request(app).post(`/v1/sessions/${id}/turn/stop`).expect(204);
    const cut = await read();
    const sent = await request(app).post(`/v1/sessions/${id}/queue/send`).send({ prompt: "Reprends par les tests" });

    // Assert
    expect(before).toMatchObject({ state: "working", replyBlock: "working", isInBackground: true });
    expect(cut).toMatchObject({ state: "turn-ended", isStopped: false, isClosed: false, canReply: true });
    expect(sent.status).toBe(204);
  });
});
