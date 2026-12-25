import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import { sessionsListSchema } from "../../src/features/sessions/sessions.schema.js";
import { serversResponseSchema } from "../../src/features/servers/servers.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { app, ids, landings, post, underTest, useDemoQueues } from "./demo.testqueue.fixture.js";

// The Selo Ops the plugin asks: a stub that runs and resumes nobody.
const seloOps = createServer((_req, res) => res.end('{"canResume":false}'));
await new Promise<void>((done) => seloOps.listen(0, "127.0.0.1", done));

// `server` BR-12 to BR-16, `project` BR-78: the states and the moves the browser test needs, no process ever stopped.
describe("demo instances", { timeout: 120_000 }, () => {
  useDemoQueues({ apiUrl: `http://127.0.0.1:${String((seloOps.address() as AddressInfo).port)}` });
  afterAll(() => {
    seloOps.close();
  });

  const sessions = async () => sessionsListSchema.parse((await request(app).get("/v1/sessions").expect(200)).body).sessions;
  const waitingIn = async (name: string) => (await landings(name)).testQueue?.waiting ?? [];
  const handOver = (sessionId: string, body: object = {}) => request(app).post(`/v1/sessions/${sessionId}/instance`).set("Origin", "http://127.0.0.1:5181").send(body);
  const until = (check: () => Promise<void>) =>
    vi.waitFor(async () => {
      await app.instanceQueue.tick();
      await check();
    }, { timeout: 40_000, interval: 300 });
  const serversOf = async (name: string) => serversResponseSchema.parse((await request(app).get("/v1/servers").expect(200)).body).projects.find((p) => p.id === ids.get(name))!;

  it("holds one project per state, kept by the first ticks", async () => {
    // Act
    await app.instanceQueue.tick();
    await app.testQueue.tick();
    await app.instanceQueue.tick();

    // Assert
    expect(await underTest("instance-ticket")).toMatchObject({ state: "testing", passes: 1, instance: null, restartFailure: null });
    expect((await waitingIn("instance-ticket")).map((w) => [w.wait.rank, w.wait.isForPerson, w.wait.holder?.kind])).toEqual([[1, true, "branch"], [2, false, "branch"]]);
    expect((await waitingIn("instance-test")).map((w) => [w.wait.rank, w.wait.isForPerson, w.wait.holder?.kind])).toEqual([[1, false, "session"], [2, false, "session"]]);
    expect((await waitingIn("instance-outside")).map((w) => [w.wait.isForPerson, w.wait.holder?.kind])).toEqual([[true, "foreign"]]);
    expect((await serversOf("instance-test")).instanceTurn?.sessionTitle).toContain("factures");
    expect((await serversOf("instance-outside")).checkouts[0]?.servers[0]?.foreign).toMatchObject({ pid: 41_872 });
  });

  it("lends the ticket's instance, then gives it back with its app", async () => {
    // Arrange
    const [first] = await waitingIn("instance-ticket");

    // Act
    const res = await handOver(first!.sessionId).expect(200);

    // Assert
    expect(res.body).toEqual({ action: "given" });
    expect(await underTest("instance-ticket")).toMatchObject({ instance: { state: "lent", sessionId: first!.sessionId } });
    expect((await serversOf("instance-ticket")).checkouts[0]?.servers[0]?.state).toBe("stopped");
    await until(async () => {
      expect(await underTest("instance-ticket")).toMatchObject({ state: "testing", passes: 1, instance: null, restartFailure: null });
    });
    expect((await serversOf("instance-ticket")).checkouts[0]?.servers[0]?.state).toBe("running");
    expect((await sessions()).find((s) => s.id === first!.sessionId)).toMatchObject({ request: expect.stringContaining("étiquette") as string, state: "job-done", instanceWait: null });
    expect(await waitingIn("instance-ticket")).toHaveLength(1);
  });

  it("goes first behind a browser test, and « Tester » waits after them", async () => {
    // Arrange
    const second = (await waitingIn("instance-test"))[1]!;

    // Act
    const res = await handOver(second.sessionId).expect(200);
    const taken = await post("instance-test", "test").expect(200);

    // Assert
    expect(res.body).toEqual({ action: "next" });
    expect((await waitingIn("instance-test"))[0]?.sessionId).toBe(second.sessionId);
    expect(taken.body).toMatchObject({ state: "testing", passes: 0, instance: { state: "waiting", rank: 3 } });
  });

  it("asks to confirm the app « Lancé ailleurs », then starts it itself once given back", async () => {
    // Arrange
    const [first] = await waitingIn("instance-outside");

    // Act
    const problem = (await handOver(first!.sessionId).expect(409)).body as ProblemDetails;
    await handOver(first!.sessionId, { programs: problem.programs?.map(({ port, pid }) => ({ port, pid })) }).expect(200);

    // Assert
    expect(problem).toMatchObject({ code: "instance_confirmation", programs: [{ name: "app", pid: 41_872 }] });
    await until(async () => {
      expect((await serversOf("instance-outside")).checkouts[0]?.servers[0]).toMatchObject({ state: "running", foreign: null, startedBy: { kind: "selo-ops" } });
    });
  });
});
