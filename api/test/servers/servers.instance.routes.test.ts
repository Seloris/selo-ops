import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { serversResponseSchema } from "../../src/features/servers/servers.schema.js";
import { buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";
import { liveSlot, MANIFEST, seedProject, writeRecord, type Ctx } from "./servers.fixtures.js";

// `server` BR-08, BR-12, `servers` FR-08: « Serveurs » and the keeper while a project's one instance is another's.
describe("the servers of a project with one instance", () => {
  let ctx: Ctx;
  beforeAll(async () => {
    ctx = await createTestContext();
  });
  beforeEach(async () => {
    await ctx.reset();
  });

  const TESTER = "a1c7e5d2-3b48-4f60-9d1e-7c2b5a8f0e31";
  const since = "2026-01-01T09:50:00.000Z";
  const harbor = () => seedProject(ctx, "harbor", { worktrees: ["menus"], manifest: { ...MANIFEST, fixedPorts: true } });
  const write = (root: string, path: string, value: object | string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), typeof value === "string" ? value : JSON.stringify(value));
  };
  const record = (root: string, values: object) => write(root, ".git/selo/instance.json", { v: 1, turn: null, tested: null, loan: null, places: [], ...values });
  const testBranch = (root: string) => {
    write(root, ".git/HEAD", "ref: refs/heads/report\n");
    write(root, ".git/selo/landings/report.json", { worktree: "report", path: `${root}/.claude/worktrees/report`, branch: "report", baseBranch: "main", sha: "0123abc", subject: "feat(home): report", readyAt: since, status: "ready" });
  };
  const crashed = (root: string) => writeRecord(root, "slots", "0", { ...liveSlot(root, 0, []), pid: 1, exited: [{ name: "api", mode: "dev", url: "http://localhost:3000", startedAt: since, exitedAt: "2026-01-01T10:00:00.000Z", exitCode: 1, asked: false, startedBy: { kind: "selo-ops" } }] });
  const project = async () => serversResponseSchema.parse((await request(ctx.app).get("/v1/servers").expect(200)).body).projects[0];
  const post = (id: string, action: string, body: object) => request(ctx.app).post(`/v1/servers/${id}/${action}`).set("Origin", "http://127.0.0.1:5173").send(body);

  it.each(["start", "restart", "take-over"])("names the session testing, and refuses a %s before anything is stopped", async (action) => {
    // Arrange
    const { id, root, worktrees } = harbor();
    ctx.seed.session(buildSessionFile({ sessionId: TESTER, root: worktrees[0]!, repo: `${root}/.git` }));
    record(root, { turn: { sessionId: TESTER, root: worktrees[0], since, given: "claim" } });

    // Act
    const shown = await project();
    const res = await post(id, action, { checkout: root, names: ["api"], isConfirmed: true, pids: [777] }).expect(409);

    // Assert
    expect(shown?.instanceTurn).toMatchObject({ sessionId: TESTER, sessionTitle: expect.any(String) as string });
    expect(res.body).toMatchObject({ code: "instance_in_test", detail: shown?.instanceTurn?.sessionTitle });
    expect([ctx.servers.starts, ctx.servers.stops, ctx.servers.kills]).toEqual([[], [], []]);
  });

  it("keeps the other checkouts waiting behind a branch under test whose app is stopped, its own starting", async () => {
    // Arrange
    const { id, root, worktrees } = harbor();
    testBranch(root);
    record(root, { tested: { branch: "report", since } });

    // Act
    const shown = await project();
    const refused = await post(id, "start", { checkout: worktrees[0], names: ["api"] });
    await post(id, "start", { checkout: root, names: ["api"] }).expect(204);

    // Assert
    expect(shown).toMatchObject({ instanceTurn: null, checkouts: [{ heldBy: null }, { holdsPorts: false, heldBy: { branch: "report", components: [] } }] });
    expect(refused.body).toMatchObject({ code: "fixed_ports_held" });
    expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
  });

  it("holds « Garder lancé » back without counting a failure, during a test and a loan, then starts again", async () => {
    // Arrange
    const { id, root } = harbor();
    await request(ctx.app).put(`/v1/servers/${id}/server-settings`).send({ checkout: root, name: "api", isKeepAlive: true }).expect(204);
    crashed(root);
    ctx.clock.set("2026-01-01T10:01:00.000Z");

    // Act
    record(root, { turn: { sessionId: TESTER, root, since, given: "claim" } });
    await ctx.serverKeeper.tick();
    record(root, { loan: { from: { kind: "app", branch: "main", root }, to: TESTER, by: "selo-ops", since, returningSince: since, servers: [{ name: "api", mode: "dev" }] } });
    await ctx.serverKeeper.tick();
    const held = ctx.servers.starts.length;
    record(root, {});
    await ctx.serverKeeper.tick();

    // Assert
    expect(held).toBe(0);
    expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
    expect((await project())?.checkouts[0]?.servers[0]?.givenUp).toBeNull();
  });

  it.each(["stop", "restart", "take-over"])("refuses a %s no page asked for, the app of the branch under test left running", async (action) => {
    // Arrange
    const { id, root } = harbor();
    testBranch(root);
    writeRecord(root, "slots", "0", liveSlot(root, 0, [{ name: "api", mode: "dev", url: "http://localhost:3000", pid: process.pid, startedAt: since, readyAt: since, startedBy: { kind: "selo-ops" } }]));

    // Act
    await request(ctx.app).post(`/v1/servers/${id}/${action}`).send({ checkout: root, names: ["api"], isConfirmed: true, pids: [777] }).expect(403);

    // Assert
    expect([ctx.servers.stops, ctx.servers.kills]).toEqual([[], []]);
  });

  it("starts a service of the project meanwhile", async () => {
    // Arrange
    const { id, root } = harbor();
    record(root, { turn: { sessionId: TESTER, root, since, given: "claim" } });

    // Act
    await post(id, "start", { checkout: null, names: ["mailpit"] }).expect(204);

    // Assert
    expect(ctx.servers.starts).toEqual([{ root, names: ["mailpit"] }]);
  });

  it("reads no queue for ports forced fixed in Selo Ops alone", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    record(root, { turn: { sessionId: TESTER, root, since, given: "claim" } });
    await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ isFixedPortsForced: true }).expect(200);

    // Act, Assert
    expect(await project()).toMatchObject({ fixedPorts: true, instanceTurn: null });
  });
});
