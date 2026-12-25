import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { serversResponseSchema } from "../../src/features/servers/servers.schema.js";
import { createTestContext } from "../setup.js";
import { fwd, seedProject, type Ctx } from "./servers.fixtures.js";

// The test clock's own start.
const START = Date.parse("2026-01-01T00:00:00.000Z");

// `server` BR-05: the process of a port kept for the lists, never for an action. A project of its own per test: what is
// kept outlives reset().
describe("the processes kept for the lists", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestContext({ processKeptMs: 30_000 });
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const processOf = (root: string, port: number, pid: number) => ({ port, pid, name: "node.exe", path: `${fwd(root)}/node.exe`, commandLine: null });
  const shownPid = async (name: string) => {
    const res = await request(ctx.app).get("/v1/servers").expect(200);
    const project = serversResponseSchema.parse(res.body).projects.find((p) => p.name === name);
    return project?.checkouts[0]?.servers.find((s) => s.name === "api")?.foreign?.pid ?? null;
  };
  const at = (ms: number) => ctx.clock.set(new Date(START + ms).toISOString());

  it("looks once while the same ports answer, again after 30 s, for another port, or once a port went silent", async () => {
    // Arrange
    const { root } = seedProject(ctx, "kept-list");
    ctx.servers.listen(processOf(root, 3000, 41));

    // Act
    const first = [await shownPid("kept-list"), await shownPid("kept-list")];
    at(29_999);
    await shownPid("kept-list");
    const whileKept = ctx.servers.lookups.length;
    at(30_000);
    await shownPid("kept-list");
    const afterAge = ctx.servers.lookups.length;
    ctx.servers.listen(processOf(root, 5173, 42));
    await shownPid("kept-list");
    const afterPort = ctx.servers.lookups.length;
    ctx.servers.silence();
    const silent = await shownPid("kept-list");
    ctx.servers.listen(processOf(root, 3000, 43));
    ctx.servers.listen(processOf(root, 5173, 42));
    const back = await shownPid("kept-list");

    // Assert
    expect(first).toEqual([41, 41]);
    expect([whileKept, afterAge, afterPort]).toEqual([1, 2, 3]);
    expect([silent, back]).toEqual([null, 43]);
  });

  it("looks again on the next read when a port's process was not found", async () => {
    // Arrange
    const { root } = seedProject(ctx, "kept-missing");
    ctx.servers.answer(3000);

    // Act
    const missing = await shownPid("kept-missing");
    ctx.servers.listen(processOf(root, 3000, 51));

    // Assert
    expect([missing, await shownPid("kept-missing")]).toEqual([null, 51]);
  });

  it("takes over only the process there now: one that replaced the one shown is refused, then shown", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "kept-action");
    ctx.servers.listen(processOf(root, 3000, 61));
    const shown = await shownPid("kept-action");
    ctx.servers.silence();
    ctx.servers.listen(processOf(root, 3000, 62));
    const takeOver = (pid: number) => request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true, pids: [pid] });

    // Act
    const refused = await takeOver(61);
    const killedByRefusal = [...ctx.servers.kills];
    const shownAfter = await shownPid("kept-action");
    const taken = await takeOver(62);

    // Assert
    expect([shown, refused.status, refused.body.code, shownAfter]).toEqual([61, 409, "pid_changed", 62]);
    expect(killedByRefusal).toEqual([]);
    expect(taken.status).toBe(204);
    expect(ctx.servers.kills).toEqual([62]);
  });
});
