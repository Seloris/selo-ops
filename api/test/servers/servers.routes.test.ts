import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { projectServerSettingsResponseSchema, serverLogSchema, serversResponseSchema, type Server } from "../../src/features/servers/servers.schema.js";
import { buildProjectFile, buildRun, buildSessionFile } from "../factories.js";
import { BUG_MONITOR_ROOT, createTestContext } from "../setup.js";
import { BOOT, entry, fwd, liveSlot, MANIFEST, seedProject, writeLog, writeRecord, type Ctx } from "./servers.fixtures.js";

const serverOf = (body: unknown, project: string, checkout: number, name: string): Server => {
  const p = serversResponseSchema.parse(body).projects.find((x) => x.name === project);
  const s = p?.checkouts[checkout]?.servers.find((x) => x.name === name);
  if (s === undefined) throw new Error(`no ${name}`);
  return s;
};

describe("servers routes", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  describe("GET /v1/servers", () => {
    it("leaves out a worktree whose checkout is no longer on disk (no folder, or a leftover with no .git) unless a live run holds it", async () => {
      // Arrange
      const { root, worktrees } = seedProject(ctx, "atelier-web", { worktrees: ["kept", "ghost", "leftover", "held"] });
      rmSync(worktrees[1] ?? "", { recursive: true, force: true });
      // A removal that failed half-way leaves files but no `.git`.
      rmSync(join(worktrees[2] ?? "", ".git"));
      // One whose server still runs stays, so that it can be stopped.
      rmSync(join(worktrees[3] ?? "", ".git"));
      writeRecord(root, "slots", "1", liveSlot(worktrees[3] ?? "", 1, [entry("api", 3010)]));

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      const body = serversResponseSchema.parse(res.body);
      expect(body.projects[0]?.checkouts.map((c) => c.worktree)).toEqual([null, "held", "kept"]);
    });

    it("reads each component's state and launcher from the run records, its url on the checkout's slot", async () => {
      // Arrange
      const { root, worktrees } = seedProject(ctx, "atelier-web", { worktrees: ["export-pdf"] });
      const wt = worktrees[0] ?? "";
      const session = buildSessionFile({ root: wt, status: "live", runs: [buildRun({ request: "/selo-flow:fastlane Export PDF des factures --questions none" })] });
      ctx.seed.session(session);
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173, { readyAt: null })]));
      const log = writeLog(root, "1/api.dev.log", ["listening", "Error: Cannot find module './pdf/render.js'"]);
      writeRecord(root, "slots", "1", {
        slot: 1, root: wt, pid: 1, boot: BOOT(), startedAt: "2026-01-01T09:00:00.000Z", stoppedAt: "2026-01-01T10:00:00.000Z", components: [],
        exited: [{ name: "api", mode: "dev", url: "http://localhost:3010", startedAt: "2026-01-01T09:00:01.000Z", exitedAt: "2026-01-01T10:00:00.000Z", exitCode: 1, asked: false, startedBy: { kind: "session", sessionId: session.sessionId }, log }],
      });

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(res.status).toBe(200);
      const body = serversResponseSchema.parse(res.body);
      const project = body.projects[0];
      expect(project?.checkouts.map((c) => [c.isBase, c.worktree, c.slot])).toEqual([[true, null, 0], [false, "export-pdf", 1]]);
      expect(serverOf(res.body, "atelier-web", 0, "api")).toMatchObject({ state: "running", url: "http://localhost:3000", port: 3000, startedBy: { kind: "selo-ops" }, hasLog: false, missingServices: ["mailpit"] });
      expect(serverOf(res.body, "atelier-web", 0, "web").state).toBe("starting");
      expect(serverOf(res.body, "atelier-web", 1, "api")).toMatchObject({
        state: "crashed", exitCode: 1, lastLine: "Error: Cannot find module './pdf/render.js'", exitedAt: "2026-01-01T10:00:00.000Z",
        startedBy: { kind: "session", sessionId: session.sessionId, sessionTitle: "Export PDF des factures", isSessionOpen: true, isSessionLinkable: true }, hasLog: true,
      });
      // `server` BR-01: a component without `serve` is no server; one never run is stopped, on its checkout's slot.
      expect(project?.checkouts[1]?.servers.map((s) => [s.name, s.state, s.url])).toEqual([["api", "crashed", "http://localhost:3010"], ["web", "stopped", "http://localhost:5183"]]);
      expect(body.crashedCount).toBe(1);
    });

    it("reads a record of before selo-flow 3.13.0 as running with no launcher, and a demo as read only", async () => {
      // Arrange
      const { root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", { ...liveSlot(root, 0, [{ name: "api", mode: "dev", url: "http://localhost:3000", pid: process.pid }, { name: "web", mode: "demo", url: "http://localhost:5181", pid: process.pid }]), v: undefined });

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serverOf(res.body, "atelier-web", 0, "api")).toMatchObject({ state: "running", startedBy: null, isDemo: false });
      expect(serverOf(res.body, "atelier-web", 0, "web")).toMatchObject({ state: "running", isDemo: true });
    });

    it("reads a run its machine's reboot ended as stopped, not crashed", async () => {
      // Arrange
      const { root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", { ...liveSlot(root, 0, [entry("api", 3000)]), boot: BOOT() - 86_400_000 });

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serverOf(res.body, "atelier-web", 0, "api")).toMatchObject({ state: "stopped", exitCode: null });
    });

    it("lists the services of the base manifest with their state, those who need them, and the seen ones", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "services", "mailpit", { name: "mailpit", port: 8025, pid: 1, boot: BOOT(), startedAt: "2026-01-01T08:00:00.000Z", readyAt: "2026-01-01T08:00:01.000Z", startedBy: { kind: "selo-ops" }, exitedAt: "2026-01-01T09:00:00.000Z", exitCode: "signal", asked: true });
      await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ seenServices: [{ name: "SQL Server", windowsService: "MSSQLSERVER" }] }).expect(200);
      ctx.servers.answerSeen((t) => t.windowsService === "MSSQLSERVER");

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      const project = serversResponseSchema.parse(res.body).projects[0];
      expect(project?.services).toEqual([expect.objectContaining({ name: "mailpit", state: "stopped", usedBy: ["api"], isOutside: false, startedBy: expect.objectContaining({ kind: "selo-ops" }) })]);
      expect(project?.seenServices).toEqual([{ name: "SQL Server", port: null, windowsService: "MSSQLSERVER", processName: null, isRunning: true }]);
    });

    it("says when a project has no selo.yaml, and when its manifest cannot be read", async () => {
      // Arrange
      const plain = fwd(ctx.code.repo("compta-pme"));
      ctx.seed.project(buildProjectFile({ root: plain, manifest: { name: "compta-pme" } }));
      const broken = fwd(ctx.code.repo("broken"));
      ctx.seed.project(buildProjectFile({ root: broken, manifest: { name: "broken" } }));
      writeFileSync(join(broken, "selo.yaml"), "name: broken\n");

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      const projects = serversResponseSchema.parse(res.body).projects;
      expect(projects.map((p) => [p.name, p.manifest, p.error === null])).toEqual([["broken", "error", false], ["compta-pme", "missing", true]]);
    });

    it("shows a port answering with no record as « Lancé ailleurs » only when its process runs from inside that checkout", async () => {
      // Arrange
      const { root, worktrees } = seedProject(ctx, "harbor", { worktrees: ["menus"] });
      const wt = worktrees[0] ?? "";
      ctx.servers.listen({ port: 3000, pid: 31072, name: "Harbor.Api.exe", path: `${root}/api/bin/Harbor.Api.exe`, commandLine: null });
      // The worktree lies inside the base checkout's folder: its process is the worktree's, never the base's.
      writeRecord(root, "slots", "1", { slot: 1, root: wt, pid: 1, boot: BOOT(), startedAt: "2026-01-01T09:00:00.000Z", stoppedAt: "2026-01-01T09:30:00.000Z", components: [], exited: [] });
      ctx.servers.listen({ port: 5183, pid: 3028, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/node_modules/vite/bin/vite.js` });

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serverOf(res.body, "harbor", 0, "api")).toMatchObject({ state: "running", foreign: { pid: 31072, program: "Harbor.Api.exe", folder: `${root}/api/bin` }, startedBy: { kind: "terminal" } });
      expect(serverOf(res.body, "harbor", 1, "web")).toMatchObject({ state: "stopped", foreign: null });
    });

    it("never takes a process of a sibling folder for the checkout's: `{root}-old`, a worktree `feat2` for `feat`", async () => {
      // Arrange
      const { root } = seedProject(ctx, "harbor", { worktrees: ["feat"] });
      ctx.servers.listen({ port: 3000, pid: 41, name: "Harbor.Api.exe", path: `${root}-old/api/bin/Harbor.Api.exe`, commandLine: `"${root}-old/api/bin/Harbor.Api.exe"` });
      ctx.servers.listen({ port: 5173, pid: 42, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/.claude/worktrees/feat2/node_modules/vite/bin/vite.js` });

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serverOf(res.body, "harbor", 0, "api").foreign).toBeNull();
      expect(serverOf(res.body, "harbor", 1, "web").foreign).toBeNull();
    });

    it("reads a service of the selo.yaml answering with no run record as running outside selo, no launcher", async () => {
      // Arrange
      seedProject(ctx, "atelier-web");
      ctx.servers.answer(8025);

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serversResponseSchema.parse(res.body).projects[0]?.services[0]).toMatchObject({ name: "mailpit", state: "running", isOutside: true, startedBy: null, startedAt: null });
    });

    it("locks Selo Ops' own reserved ports on its own checkout", async () => {
      // Arrange
      seedProject(ctx, "selo-ops", { folder: BUG_MONITOR_ROOT });
      ctx.servers.answer(3900);
      ctx.servers.answer(3901);

      // Act
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serversResponseSchema.parse(res.body).projects[0]?.checkouts[0]?.desktopPorts).toEqual([3900, 3901]);
    });

    it("gives a fixed-ports project's ports to the checkout running servers, the others waiting", async () => {
      // Arrange
      const { id, root, worktrees } = seedProject(ctx, "harbor", { worktrees: ["menus"], manifest: { ...MANIFEST, fixedPorts: true } });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000)]));

      // Act
      const res = await request(ctx.app).get("/v1/servers");
      const refused = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: worktrees[0], names: ["api"] });

      // Assert
      const project = serversResponseSchema.parse(res.body).projects[0];
      expect(project?.fixedPorts).toBe(true);
      expect(project?.checkouts.map((c) => [c.holdsPorts, c.heldBy])).toEqual([[true, null], [false, { branch: "main", components: ["api"] }]]);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe("fixed_ports_held");
      expect(ctx.servers.starts).toEqual([]);
    });
  });

  describe("POST /v1/servers/{id}/start", () => {
    it("starts the named components of a checkout through the runner, « Garder lancé »'s give-up cleared", async () => {
      // Arrange
      const { id, worktrees } = seedProject(ctx, "atelier-web", { worktrees: ["export-pdf"] });

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: worktrees[0], names: ["api", "web"] });

      // Assert
      expect(res.status).toBe(204);
      expect(ctx.servers.starts).toEqual([{ root: worktrees[0], names: ["api", "web"] }]);
    });

    it("starts a service on the base checkout", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: null, names: ["mailpit"] }).expect(204);

      // Assert
      expect(ctx.servers.starts).toEqual([{ root, names: ["mailpit"] }]);
    });

    it.each([
      ["an unknown checkout", { checkout: "C:/elsewhere", names: ["api"] }, 404],
      ["an unknown component", { checkout: null, names: ["api"] }, 404],
      ["a component without serve", { checkout: "BASE", names: ["lib"] }, 404],
      ["a name that is no name", { checkout: null, names: ["../x"] }, 400],
    ])("refuses %s, nothing started", async (_case, body, status) => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ ...body, checkout: body.checkout === "BASE" ? root : body.checkout });

      // Assert
      expect(res.status).toBe(status);
      expect(ctx.servers.starts).toEqual([]);
    });

    it("refuses a start whose port another program holds, naming it", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: { ...MANIFEST, fixedPorts: true } });
      ctx.servers.listen({ port: 3000, pid: 777, name: "java.exe", path: "C:/jdk/bin/java.exe", commandLine: null });

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: root, names: ["api"] });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "port_held", held: { port: 3000, program: "java.exe", pid: 777 } });
      expect(ctx.servers.starts).toEqual([]);
    });

    it("refuses a project's forced fixed ports when run.mjs would take another slot than 0", async () => {
      // Arrange
      const { id, root, worktrees } = seedProject(ctx, "atelier-web", { worktrees: ["menus"] });
      await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ isFixedPortsForced: true }).expect(200);
      writeRecord(root, "slots", "1", { slot: 1, root: worktrees[0], pid: 1, boot: BOOT(), startedAt: "2026-01-01T09:00:00.000Z", stoppedAt: "2026-01-01T09:30:00.000Z", components: [], exited: [] });

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: worktrees[0], names: ["api"] });

      // Assert
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("fixed_ports_slot");
    });

    it("gives the runner's refusal and its reason", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const { BusinessRuleError, AppError } = await import("../../src/shared/errors.js");
      ctx.servers.answerStart(() => Promise.reject(new BusinessRuleError("plugin_too_old", "selo-flow 3.12.0 is installed")));

      // Act
      const old = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: root, names: ["api"] });
      ctx.servers.answerStart(() => Promise.reject(new AppError(502, "server_start_failed", "api exited (1) before answering")));
      const failed = await request(ctx.app).post(`/v1/servers/${id}/start`).send({ checkout: root, names: ["api"] });

      // Assert
      expect([old.status, old.body.code]).toEqual([422, "plugin_too_old"]);
      expect([failed.status, failed.body.detail]).toEqual([502, "api exited (1) before answering"]);
    });

    it("refuses a write from another origin (hostGuard)", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/start`).set("Origin", "https://evil.example").send({ checkout: root, names: ["api"] });

      // Assert
      expect(res.status).toBe(403);
      expect(ctx.servers.starts).toEqual([]);
    });
  });

  describe("POST /v1/servers/{id}/stop and restart", () => {
    it("asks a confirmation before stopping a server of an open session, then stops it", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const session = buildSessionFile({ root, status: "live" });
      ctx.seed.session(session);
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { startedBy: { kind: "session", sessionId: session.sessionId } })]));

      // Act
      const refused = await request(ctx.app).post(`/v1/servers/${id}/stop`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"] });
      const confirmed = await request(ctx.app).post(`/v1/servers/${id}/stop`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true });

      // Assert
      expect([refused.status, refused.body.code]).toEqual([409, "session_server"]);
      expect(confirmed.status).toBe(204);
      expect(ctx.servers.stops).toEqual([{ root, names: ["api"] }]);
    });

    it("stops Selo Ops' own server, or one of an ended session, without a question; restarts stop then start", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const session = buildSessionFile({ root, status: "ended" });
      ctx.seed.session(session);
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173, { startedBy: { kind: "session", sessionId: session.sessionId } })]));

      // Act
      await request(ctx.app).post(`/v1/servers/${id}/stop`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api", "web"] }).expect(204);
      await request(ctx.app).post(`/v1/servers/${id}/restart`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"] }).expect(204);

      // Assert
      expect(ctx.servers.stops).toEqual([{ root, names: ["api", "web"] }, { root, names: ["api"] }]);
      expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
    });

    it("asks a confirmation before restarting a server of an open session, stopping nothing first", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const session = buildSessionFile({ root, status: "live" });
      ctx.seed.session(session);
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { startedBy: { kind: "session", sessionId: session.sessionId } })]));

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/restart`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"] });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "session_server"]);
      expect(ctx.servers.stops).toEqual([]);
      expect(ctx.servers.starts).toEqual([]);
    });

    it("never stops a demo", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5181, { mode: "demo" })]));

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/stop`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["web"] });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "server_locked"]);
      expect(ctx.servers.stops).toEqual([]);
    });
  });

  describe("POST /v1/servers/{id}/take-over", () => {
    it("stops the process of a server « Lancé ailleurs » once confirmed, waits for its port, then starts it", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "harbor");
      ctx.servers.listen({ port: 3000, pid: 31072, name: "Harbor.Api.exe", path: `${root}/api/bin/Harbor.Api.exe`, commandLine: null });

      // Act
      const unconfirmed = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"] });
      const res = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true, pids: [31072] });

      // Assert
      expect([unconfirmed.status, unconfirmed.body.code]).toEqual([409, "confirmation_needed"]);
      expect(res.status).toBe(204);
      expect(ctx.servers.kills).toEqual([31072]);
      expect(ctx.servers.starts).toEqual([{ root, names: ["api"] }]);
    });

    it("refuses to take over a server no process from its checkout holds", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "harbor");
      ctx.servers.listen({ port: 3000, pid: 9, name: "java.exe", path: "C:/jdk/bin/java.exe", commandLine: null });

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true, pids: [9] });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "not_foreign"]);
      expect(ctx.servers.kills).toEqual([]);
    });

    it("kills nothing when one of the rows taken over is not « Lancé ailleurs »", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "harbor");
      ctx.servers.listen({ port: 3000, pid: 31072, name: "Harbor.Api.exe", path: `${root}/api/bin/Harbor.Api.exe`, commandLine: null });

      // Act
      const res = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api", "web"], isConfirmed: true, pids: [31072, 5] });

      // Assert
      expect([res.status, res.body.code]).toEqual([409, "not_foreign"]);
      expect(ctx.servers.kills).toEqual([]);
      expect(ctx.servers.starts).toEqual([]);
    });

    it("refuses a pid other than the one confirmed, or Selo Ops' own, killing nothing", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "harbor");
      ctx.servers.listen({ port: 3000, pid: 31072, name: "Harbor.Api.exe", path: `${root}/api/bin/Harbor.Api.exe`, commandLine: null });
      ctx.servers.listen({ port: 5173, pid: process.pid, name: "node.exe", path: `${root}/web/node.exe`, commandLine: null });

      // Act
      const changed = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true, pids: [31000] });
      const own = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["web"], isConfirmed: true, pids: [process.pid] });
      const missing = await request(ctx.app).post(`/v1/servers/${id}/take-over`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"], isConfirmed: true });

      // Assert
      expect([changed.status, changed.body.code]).toEqual([409, "pid_changed"]);
      expect([own.status, own.body.code]).toEqual([409, "pid_changed"]);
      expect([missing.status, missing.body.code]).toEqual([409, "confirmation_needed"]);
      expect(ctx.servers.kills).toEqual([]);
    });
  });

  describe("GET /v1/servers/{id}/log", () => {
    it("gives the latest lines, the file before it first when short, and Selo Ops' own events", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const log = writeLog(root, "0/api.dev.log", ["listening on 3000", "boom"]);
      writeFileSync(`${log}.1`, "older\n");
      writeRecord(root, "slots", "0", { ...liveSlot(root, 0, []), exited: [{ name: "api", mode: "dev", url: "http://localhost:3000", startedAt: "2026-01-01T09:00:01.000Z", exitedAt: "2026-01-01T09:05:00.000Z", exitCode: 1, asked: false, startedBy: { kind: "selo-ops" }, log }] });

      // Act
      const res = await request(ctx.app).get(`/v1/servers/${id}/log`).query({ checkout: root, name: "api" });

      // Assert
      expect(res.status).toBe(200);
      expect(serverLogSchema.parse(res.body)).toMatchObject({
        state: "crashed",
        command: "npm start",
        port: 3000,
        lines: ["older", "listening on 3000", "boom"],
        events: [
          { at: "2026-01-01T09:00:01.000Z", kind: "start", exitCode: null, startedBy: { kind: "selo-ops" } },
          { at: "2026-01-01T09:05:00.000Z", kind: "crash", exitCode: 1, startedBy: null },
        ],
      });
    });
  });

  it("reads no log a record names outside the repository's selo/logs", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    const outside = fwd(join(root, "secret.txt"));
    writeFileSync(outside, "secret\n");
    writeRecord(root, "slots", "0", { ...liveSlot(root, 0, []), exited: [{ name: "api", mode: "dev", url: "http://localhost:3000", startedAt: "2026-01-01T09:00:01.000Z", exitedAt: "2026-01-01T09:05:00.000Z", exitCode: 1, asked: false, log: outside }] });

    // Act
    const list = await request(ctx.app).get("/v1/servers");
    const log = await request(ctx.app).get(`/v1/servers/${id}/log`).query({ checkout: root, name: "api" });

    // Assert
    expect(serverOf(list.body, "atelier-web", 0, "api")).toMatchObject({ state: "crashed", lastLine: null, hasLog: false });
    expect(log.body.lines).toEqual([]);
  });

  it("stops without a question a server whose session is archived", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    const session = buildSessionFile({ root, status: "live" });
    ctx.seed.session(session);
    await request(ctx.app).put(`/v1/sessions/${session.sessionId}/archive`).expect((res) => expect(res.status).toBeLessThan(300));
    writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { startedBy: { kind: "session", sessionId: session.sessionId } })]));

    // Act
    const res = await request(ctx.app).post(`/v1/servers/${id}/stop`).set("Origin", "http://127.0.0.1:5173").send({ checkout: root, names: ["api"] });

    // Assert
    expect(res.status).toBe(204);
  });

  describe("settings", () => {
    it("keeps a server's « Garder lancé » and « Relancer sur changement »", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      await request(ctx.app).put(`/v1/servers/${id}/server-settings`).send({ checkout: root, name: "api", isKeepAlive: true, isRestartOnChange: true }).expect(204);
      const res = await request(ctx.app).get("/v1/servers");

      // Assert
      expect(serverOf(res.body, "atelier-web", 0, "api")).toMatchObject({ isKeepAlive: true, isRestartOnChange: true });
    });

    it("guesses a component's reload from its command, the person's word winning, and suggests known dev services running", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");
      ctx.servers.answer(6379);
      ctx.servers.answer(8025);

      // Act
      const before = projectServerSettingsResponseSchema.parse((await request(ctx.app).get(`/v1/servers/${id}/settings`).expect(200)).body);
      const after = projectServerSettingsResponseSchema.parse((await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ reloads: { name: "api", value: true } }).expect(200)).body);

      // Assert
      expect(before.components).toEqual([{ name: "api", reloads: false, isGuess: true }, { name: "web", reloads: true, isGuess: true }]);
      expect(after.components[0]).toEqual({ name: "api", reloads: true, isGuess: false });
      // Mailpit is declared in selo.yaml: never suggested.
      expect(before.suggestedServices).toEqual([{ name: "Redis", port: 6379 }]);
    });

    it("refuses a seen service with neither a port, a service nor a process name", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).put(`/v1/servers/${id}/settings`).send({ seenServices: [{ name: "SQL Server" }] });

      // Assert
      expect(res.status).toBe(400);
    });

    it("drops a removed worktree's settings at the next read", async () => {
      // Arrange
      const { id, worktrees } = seedProject(ctx, "atelier-web", { worktrees: ["gone"] });
      await request(ctx.app).put(`/v1/servers/${id}/server-settings`).send({ checkout: worktrees[0], name: "api", isKeepAlive: true }).expect(204);
      ctx.seed.project(buildProjectFile({ root: worktrees[0] ?? "", repo: "C:/other/.git", manifest: { name: "other" } }));

      // Act
      await request(ctx.app).get("/v1/servers").expect(200);

      // Assert
      const { createAppSettingsRepository } = await import("../../src/features/settings/settings.repository.js");
      const stored = (await createAppSettingsRepository(ctx.db).read("servers")) as { servers: Record<string, unknown> };
      expect(Object.keys(stored.servers)).toEqual([]);
    });
  });
});
