import { rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_TOOLS } from "../../src/features/agent-tools/agent-tools.schema.js";
import { INSTANCE_TURN_PROMPT } from "../../src/features/sessions/sessions.instance.js";
import { instanceHandedOverSchema } from "../../src/features/sessions/sessions.schema.js";
import type { RunManifest } from "../../src/features/servers/servers.runner.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildProjectFile } from "../factories.js";
import { BUG_MONITOR_ROOT } from "../setup.js";
import { A, app, B, C, CLAIMED, ctx, ended, ENDED, full, listener, low, NOW, occupy, place, placed, port, read, record, resumedFor, root, seedRecord, session, settled, sleeper, testBranch, tick, turn, usageIs, useInstanceQueue, worktree, write } from "./sessions.instance.fixture.js";

// `server` BR-14, BR-15: « Tu peux prendre la main », and the instance given back.
describe("the instance lent on the person's click", { timeout: 30_000 }, () => {
  useInstanceQueue();

  const ORIGIN = "http://127.0.0.1:5173";
  const handOver = (id: string, body: object = {}) => request(ctx.app).post(`/v1/sessions/${id}/instance`).set("Origin", ORIGIN).send(body);
  const given = async (id: string, body: object = {}) => instanceHandedOverSchema.parse((await handOver(id, body).expect(200)).body).action;
  const refused = async (id: string, body: object = {}) => (await handOver(id, body).expect(409)).body as ProblemDetails;
  const component = (name: string, pid: number, mode = "dev") => ({ name, mode, url: `http://127.0.0.1:${String(port)}`, pid, startedAt: new Date().toISOString(), readyAt: ENDED, startedBy: { kind: "selo-ops" } });
  const manifest = (): RunManifest => ({ fixedPorts: true, services: [], components: [{ name: "srv", path: "srv", port, serve: "node server.mjs", reloads: false, services: [], kind: "api", needs: [] }] });
  const loan = (values: object = {}) => ({ from: { kind: "branch", branch: "report", root, since: CLAIMED }, to: A, by: "selo-ops", since: CLAIMED, returningSince: ENDED, servers: [{ name: "srv", mode: "dev" }], ...values });
  const returned = () => vi.waitFor(() => expect(record().loan).toBeNull());
  // The test over: its session's turn ended after the message.
  const tested = async (id: string) => {
    ctx.clock.set("2026-01-01T10:20:00.000Z");
    await session(id, "job-done", { updatedAt: "2026-01-01T10:19:00.000Z" });
    await tick();
  };

  beforeEach(async () => {
    await session(A);
    await session(B);
    ctx.servers.manifest(root, manifest());
  });

  describe("who may give it", () => {
    it("refuses a request with no Origin, nothing stopped", async () => {
      // Arrange
      const srv = sleeper();
      testBranch("report");
      app(root, [component("srv", srv.pid!)]);
      seedRecord({ places: [place(A)] });

      // Act
      await request(ctx.app).post(`/v1/sessions/${A}/instance`).send({}).expect(403);
      await request(ctx.app).post(`/v1/sessions/${A}/instance`).set("Origin", "https://example.com").send({}).expect(403);

      // Assert
      expect(record()).toMatchObject({ turn: null, loan: null, places: [{ sessionId: A }] });
      expect(srv.exitCode).toBeNull();
    });

    it("is in no agent tool", () => {
      expect(AGENT_TOOLS.filter((t) => /instance|prendre la main|passer en premier/i.test(`${t.name} ${t.description}`)).map((t) => t.name)).toEqual([]);
    });
  });

  describe("given", () => {
    it("stops the app of the ticket under test, the session resumed once, then starts it again before the next place", async () => {
      // Arrange
      const srv = sleeper();
      testBranch("report");
      app(root, [component("srv", srv.pid!)]);
      seedRecord({ tested: { branch: "report" }, places: [place(B), place(A)] });

      // Act
      const action = await given(A);
      await ended(srv);
      const lent = record();
      const again = await given(A);
      await tick();
      await resumedFor(A);
      await settled();
      await tick();
      const startsDuring = ctx.servers.starts.length;
      await tested(A);
      await returned();
      await tick();

      // Assert
      expect([action, again]).toEqual(["given", "given"]);
      expect(lent).toMatchObject({ turn: { sessionId: A, given: "selo-ops" }, loan: { from: { kind: "branch", branch: "report" }, servers: [{ name: "srv", mode: "dev" }] }, places: [{ sessionId: B }] });
      expect(ctx.resumes.map((r) => [r.sessionId, r.prompt])).toEqual([[A, INSTANCE_TURN_PROMPT]]);
      expect(startsDuring).toBe(0);
      expect(ctx.servers.starts).toEqual([{ root, names: ["srv"] }]);
      expect(record()).toMatchObject({ turn: null, tested: { branch: "report" }, places: [{ sessionId: B }] });
    });

    it("starts nothing again behind a ticket whose app was stopped", async () => {
      // Arrange
      testBranch("report");
      seedRecord({ places: [place(A)] });

      // Act
      const action = await given(A);
      await tick();
      await resumedFor(A);
      await settled();
      await tested(A);

      // Assert
      expect(action).toBe("given");
      expect(record()).toMatchObject({ turn: null, loan: null });
      expect(ctx.servers.starts).toEqual([]);
    });

    it("starts a worktree's app again in that worktree, its demo as a demo", async () => {
      // Arrange
      const [srv, demo] = [sleeper(), sleeper()];
      await session(C);
      write(`.claude/worktrees/${C.slice(0, 2)}/.git`, "gitdir: x\n");
      ctx.servers.manifest(worktree(C), manifest());
      ctx.seed.project(buildProjectFile({ root: worktree(C), repo: `${root}/.git`, branch: "claude/filters" }));
      app(worktree(C), [component("srv", srv.pid!), component("srv", demo.pid!, "demo")]);
      seedRecord({ places: [place(A)] });

      // Act
      await given(A);
      await Promise.all([ended(srv), ended(demo)]);
      await tick();
      await resumedFor(A);
      await settled();
      await tested(A);
      await returned();

      // Assert
      expect(ctx.servers.starts).toEqual([{ root: worktree(C), names: ["srv"] }, { root: worktree(C), names: ["srv"], isDemo: true }]);
    });

    it("only puts its place first behind another browser test, which is not cut", async () => {
      // Arrange
      await session(C, "working");
      seedRecord({ turn: turn(C), places: [place(B), place(A)] });

      // Act
      const action = await given(A);

      // Assert
      expect(action).toBe("next");
      expect(record()).toMatchObject({ turn: { sessionId: C }, loan: null, places: [{ sessionId: A }, { sessionId: B }] });
      expect(ctx.resumes).toEqual([]);
    });
  });

  describe("an app « Lancé ailleurs »", () => {
    const outside = async (commandLine = `node ${root}/srv/server.mjs`) => {
      const child = await listener();
      ctx.servers.listen({ port, pid: child.pid!, name: "node.exe", path: null, commandLine });
      seedRecord({ places: [place(A)] });
      return child;
    };

    it("asks first, naming it, then stops the one confirmed and starts it through Selo Ops once given back", async () => {
      // Arrange
      const child = await outside();

      // Act
      const problem = await refused(A);
      const before = [child.exitCode, record().turn];
      const action = await given(A, { programs: [{ port, pid: child.pid }] });
      await ended(child);
      ctx.servers.free(port);
      await tick();
      await resumedFor(A);
      await settled();
      ctx.servers.starts.length = 0;
      await tested(A);
      await returned();

      // Assert
      expect(problem).toMatchObject({ code: "instance_confirmation", programs: [{ name: "srv", port, pid: child.pid, program: "node.exe", folder: root }] });
      expect(before).toEqual([null, null]);
      expect(action).toBe("given");
      expect(ctx.servers.starts).toEqual([{ root, names: ["srv"] }]);
    });

    it("stops nothing when its process is no longer the one confirmed", async () => {
      // Arrange
      const child = await outside();

      // Act
      const problem = await refused(A, { programs: [{ port, pid: child.pid! + 1 }] });

      // Assert
      expect(problem.code).toBe("pid_changed");
      expect(child.exitCode).toBeNull();
      expect(record()).toMatchObject({ turn: null, places: [{ sessionId: A }] });
    });

    it("names a program it cannot place in the project and leaves it running, confirmed or not", async () => {
      // Arrange
      const child = await outside("node C:/elsewhere/server.mjs");

      // Act
      const problems = [await refused(A), await refused(A, { programs: [{ port, pid: child.pid }] })];

      // Assert
      for (const problem of problems) expect(problem).toMatchObject({ code: "port_held", held: { port, program: "node.exe", pid: child.pid } });
      expect(child.exitCode).toBeNull();
      expect(record()).toMatchObject({ turn: null, places: [{ sessionId: A }] });
    });

    it("names a port whose program is not found", async () => {
      // Arrange
      await occupy();
      seedRecord({ places: [place(A)] });

      // Act, Assert
      expect(await refused(A)).toMatchObject({ code: "port_held", held: { port, program: null, pid: null } });
    });
  });

  describe("refused, nothing stopped", () => {
    it.each<[string, () => unknown]>([
      ["not_waiting", () => { seedRecord({ places: [place(B)] }); }],
      ["cli_launch_off", () => request(ctx.app).patch("/v1/settings").send({ seloOps: { cliLaunch: false } }).expect(200)],
      ["quota_near", () => usageIs({ fiveHour: full, sevenDay: low })],
      ["instance_not_given_here", () => { rmSync(join(ctx.code.repo(BUG_MONITOR_ROOT), ".git"), { recursive: true, force: true }); }],
    ])("%s", async (code, arrange) => {
      // Arrange
      const srv = sleeper();
      app(root, [component("srv", srv.pid!)]);
      seedRecord({ places: [place(A)] });
      await arrange();

      // Act
      const problem = await refused(A);

      // Assert
      expect(problem.code).toBe(code);
      expect(srv.exitCode).toBeNull();
      expect(record()).toMatchObject({ turn: null, loan: null });
    });

    it("404 for an unknown session, 400 for programs that are not valid", async () => {
      await handOver(C).expect(404);
      await handOver(A, { programs: [{ port: 0, pid: 1 }] }).expect(400);
    });
  });

  describe("given back", () => {
    it("frees the queue when its app does not start again", async () => {
      // Arrange
      vi.spyOn(console, "warn").mockImplementation(() => {});
      ctx.servers.answerStart(() => Promise.reject(new Error("srv: port taken")));
      seedRecord({ loan: loan({ from: { kind: "app", branch: "main", root, since: CLAIMED } }), places: [place(B)] });

      // Act
      await tick();
      await returned();
      await tick();
      await resumedFor(B);

      // Assert
      expect(record()).toMatchObject({ turn: { sessionId: B } });
    });

    it("starts nothing for a branch gone from the checkout meanwhile", async () => {
      // Arrange
      testBranch("report");
      write(".git/HEAD", "ref: refs/heads/main\n");
      seedRecord({ turn: turn(A), loan: loan({ returningSince: undefined }), places: [place(B)] });

      // Act
      ctx.clock.set("2026-01-01T10:20:00.000Z");
      await session(A, "job-done", { updatedAt: "2026-01-01T10:19:00.000Z" });
      await tick();
      await resumedFor(B);

      // Assert
      expect(ctx.servers.starts).toEqual([]);
    });

    it("starts them once, after a restart of Selo Ops too", async () => {
      // Arrange
      testBranch("report");
      seedRecord({ loan: loan() });
      let finish = () => {};
      ctx.servers.answerStart(() => new Promise((done) => (finish = done)));
      const queue = ctx.restartedInstanceQueue();

      // Act
      await queue.tick();
      await vi.waitFor(() => expect(ctx.servers.starts).toHaveLength(1));
      await queue.tick();
      finish();
      await returned();
      await queue.tick();

      // Assert
      expect(ctx.servers.starts).toEqual([{ root, names: ["srv"] }]);
    });

    it("leaves to the plugin the servers a session lent itself, unless they never came back", async () => {
      // Arrange
      testBranch("report");
      const fresh = new Date().toISOString();
      seedRecord({ loan: loan({ by: "session", returningSince: fresh }) });
      ctx.clock.set(fresh);

      // Act
      await tick();
      const during = record().loan;
      ctx.clock.set(new Date(Date.parse(fresh) + 120_000).toISOString());
      await tick();

      // Assert
      expect(during).toMatchObject({ by: "session" });
      expect(record().loan).toBeNull();
      expect(ctx.servers.starts).toEqual([]);
      ctx.clock.set(NOW);
    });
  });

  it("waits for the app another checkout runs, beside a branch under test", async () => {
    // Arrange
    testBranch("report");
    app(worktree(B), [component("srv", process.pid)]);
    seedRecord({ places: [place(A)] });

    // Act, Assert
    expect(await read(A)).toMatchObject({ state: "awaiting-answer", instanceWait: { holder: { kind: "app" } } });
  });

  it("names the ticket of the branch under test", async () => {
    // Arrange
    testBranch("report");
    write(".git/selo/landings/report.json", JSON.stringify({ worktree: "report", path: worktree(B), branch: "report", baseBranch: "main", sha: "0123abc", subject: "feat(home): report", readyAt: CLAIMED, status: "ready" }));
    write(".planning/tickets.json", JSON.stringify({ next: 13, tickets: [{ id: 12, type: "dev", status: "in_progress", isStatusManual: false, title: "Rapport", fields: { description: "Le rapport" }, estimate: null, intake: "manual", rawText: null, suggestedType: null, source: null, createdAt: CLAIMED, handedAt: CLAIMED, sessionId: B, landed: null, researchSessionId: null, history: [] }] }));
    seedRecord({ places: [place(A)] });

    // Act, Assert
    expect((await read(A)).instanceWait?.holder).toMatchObject({ kind: "branch", branch: "report", ticketId: 12 });
    expect(placed()).toEqual([A]);
  });
});
