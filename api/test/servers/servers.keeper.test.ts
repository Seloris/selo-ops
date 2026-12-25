import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServerService } from "../../src/features/servers/servers.service.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { buildSessionFile } from "../factories.js";
import { createTestClock, createTestContext } from "../setup.js";
import { BOOT, entry, liveSlot, seedProject, writeLog, writeRecord, type Ctx } from "./servers.fixtures.js";

const CRASHED_AT = "2026-01-01T10:00:00.000Z";
const crashed = (root: string, exitedAt = CRASHED_AT, extra: object = {}) =>
  writeRecord(root, "slots", "0", {
    ...liveSlot(root, 0, []),
    exited: [{ name: "api", mode: "dev", url: "http://localhost:3000", startedAt: "2026-01-01T09:00:00.000Z", exitedAt, exitCode: 1, asked: false, startedBy: { kind: "selo-ops" }, log: writeLog(root, "0/api.dev.log", ["Error: boom"]), ...extra }],
  });
const at = (seconds: number) => new Date(Date.parse(CRASHED_AT) + seconds * 1000).toISOString();

async function keepAlive(ctx: Ctx, id: string, checkout: string, extra: object = {}) {
  await request(ctx.app).put(`/v1/servers/${id}/server-settings`).send({ checkout, name: "api", isKeepAlive: true, ...extra }).expect(204);
}
const stored = async (ctx: Ctx) => ((await createAppSettingsRepository(ctx.db).read("servers")) as { servers: Record<string, Record<string, unknown>> }).servers;

describe("servers keeper", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  it("reads no project while no server has a setting", async () => {
    // Arrange
    let reads = 0;
    const unused = () => {
      throw new Error("not read by the keeper");
    };
    const stored = { projects: {}, servers: {} };
    const keeper = createServerService({
      projects: { list: () => (reads++, { projects: [] }) },
      slots: { runs: unused } as never,
      instances: { read: unused },
      runner: { manifest: unused, start: unused, stop: unused } as never,
      system: {} as never,
      settings: { read: () => Promise.resolve(stored), update: unused },
      sessions: unused,
      changedFiles: {} as never,
      ownRoot: "C:/code/selo-ops",
      clock: createTestClock(),
    });

    // Act
    await keeper.tick();

    // Assert
    expect(reads).toBe(0);
  });

  it("starts a crashed server « Garder lancé » again after 2 s, not before", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    await keepAlive(ctx, id, root);
    crashed(root);

    // Act
    ctx.clock.set(at(1));
    await ctx.serverKeeper.tick();
    const before = ctx.servers.starts.length;
    ctx.clock.set(at(2));
    await ctx.serverKeeper.tick();

    // Assert
    expect(before).toBe(0);
    expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
  });

  it("waits longer after each crash, and gives up after 5 failed restarts within 10 minutes", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    await keepAlive(ctx, id, root);

    // Act: crashes 1 to 5, each restart failing again, 2, 5, 15, 30 and 60 s after.
    const waits: number[] = [];
    let t = 0;
    for (const delay of [2, 5, 15, 30, 60]) {
      crashed(root, at(t));
      ctx.clock.set(at(t + delay - 1));
      await ctx.serverKeeper.tick();
      const early = ctx.servers.starts.length;
      ctx.clock.set(at(t + delay));
      await ctx.serverKeeper.tick();
      waits.push(ctx.servers.starts.length - early);
      t += delay + 1;
    }
    crashed(root, at(t));
    ctx.clock.set(at(t + 120));
    await ctx.serverKeeper.tick();
    const res = await request(ctx.app).get("/v1/servers");

    // Assert
    expect(waits).toEqual([1, 1, 1, 1, 1]);
    expect(ctx.servers.starts).toHaveLength(5);
    expect(res.body.projects[0].checkouts[0].servers[0].givenUp).toMatchObject({ failures: 5, line: "Error: boom" });
    expect(res.body.crashedCount).toBe(1);
  });

  it("counts each refused restart once, waiting 2, 5, 15, 30 then 60 s, and gives up after the 5th", async () => {
    // Arrange: every start refused before the run records anything (a port held).
    const { id, root } = seedProject(ctx, "atelier-web");
    await keepAlive(ctx, id, root);
    crashed(root);
    ctx.servers.answerStart(() => Promise.reject(new Error("Port 3000 is held")));

    // Act: a tick every second for 3 minutes, then 10 minutes later.
    const startedAt: number[] = [];
    for (let s = 0; s <= 180; s += 1) {
      ctx.clock.set(at(s));
      const before = ctx.servers.starts.length;
      await ctx.serverKeeper.tick();
      if (ctx.servers.starts.length > before) startedAt.push(s);
    }
    ctx.clock.set(at(780));
    await ctx.serverKeeper.tick();
    const res = await request(ctx.app).get("/v1/servers");

    // Assert
    expect(startedAt).toEqual([2, 7, 22, 52, 112]);
    expect(ctx.servers.starts).toHaveLength(5);
    expect(res.body.projects[0].checkouts[0].servers[0].givenUp).toMatchObject({ failures: 5 });
  });

  it("never starts again a server whose stop was asked, and forgets it was wanted", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    await keepAlive(ctx, id, root);
    await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: root, names: ["api"] }).expect(204);
    crashed(root, CRASHED_AT, { asked: true, stoppedBy: { kind: "session", sessionId: "s" } });

    // Act
    ctx.clock.set(at(120));
    await ctx.serverKeeper.tick();

    // Assert
    expect(ctx.servers.starts).toHaveLength(1);
    expect(Object.values(await stored(ctx))[0]).toMatchObject({ isWantedRunning: false });
  });

  it("starts again a session's server that crashed, Selo Ops becoming its launcher", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    const session = buildSessionFile({ root, status: "live" });
    ctx.seed.session(session);
    await keepAlive(ctx, id, root);
    crashed(root, CRASHED_AT, { startedBy: { kind: "session", sessionId: session.sessionId } });

    // Act
    ctx.clock.set(at(5));
    await ctx.serverKeeper.tick();

    // Assert
    expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
  });

  it("starts again, once Selo Ops is back, only its own servers « Garder lancé » that a reboot ended", async () => {
    // Arrange: a fresh API, whose first tick it is.
    const fresh = await createTestContext();
    const { id, root, worktrees } = seedProject(fresh, "atelier-web", { worktrees: ["wt"] });
    const wt = worktrees[0] ?? "";
    await keepAlive(fresh, id, root);
    await keepAlive(fresh, id, wt);
    await request(fresh.app).post(`/v1/servers/${id}/start`).send({ checkout: root, names: ["api"] }).expect(204);
    const lastBoot = BOOT() - 86_400_000;
    writeRecord(root, "slots", "0", { ...liveSlot(root, 0, [entry("api", 3000)]), boot: lastBoot });
    writeRecord(root, "slots", "1", { ...liveSlot(wt, 1, [entry("api", 3010, { startedBy: { kind: "session", sessionId: "s" } })]), boot: lastBoot });

    // Act
    await fresh.serverKeeper.tick();
    await fresh.serverKeeper.tick();

    // Assert
    expect(fresh.servers.starts).toEqual([{ root, names: ["api"] }, { root, names: ["api"] }]);
  });

  it("restarts a server « Relancer sur changement » once its tracked files stopped changing for 3 s", async () => {
    // Arrange: a real repository, its api/ file changed after the server started.
    const { id, root } = seedProject(ctx, "atelier-web");
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "ignore" });
    git("init", "-q");
    mkdirSync(join(root, "api"), { recursive: true });
    writeFileSync(join(root, "api", "server.js"), "1");
    git("add", "api/server.js");
    await keepAlive(ctx, id, root, { isKeepAlive: false, isRestartOnChange: true });
    writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { startedAt: "2026-01-01T00:00:00.000Z" })]));

    // Act
    ctx.clock.set(new Date(Date.now() + 10_000).toISOString());
    await ctx.serverKeeper.tick();

    // Assert
    expect(ctx.servers.stops).toEqual([{ root, names: ["api"] }]);
    expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
  });
});
