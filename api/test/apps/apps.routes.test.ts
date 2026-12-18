import { rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appFrameSchema, appSchema, appsResponseSchema } from "../../src/features/apps/apps.schema.js";
import type { RunManifest } from "../../src/features/servers/servers.runner.js";
import { createAppSettingsRepository } from "../../src/features/settings/settings.repository.js";
import { AppError } from "../../src/shared/errors.js";
import { buildProjectFile, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";
import { entry, fwd, liveSlot, MANIFEST, seedProject, writeRecord, type Ctx } from "../servers/servers.fixtures.js";

const ADMIN = { name: "admin", path: "admin", port: 5174, serve: "npx vite", reloads: false, services: [], kind: "front", needs: ["api"] };
// web and admin both need the api; docs is a front with no serve command, worker no front.
const WITH_ADMIN: RunManifest = {
  ...MANIFEST,
  components: [
    ...MANIFEST.components,
    ADMIN,
    { name: "docs", path: "docs", port: 4000, serve: null, reloads: false, services: [], kind: "front", needs: [] },
    { name: "worker", path: "worker", port: 3500, serve: "npm start", reloads: false, services: [], kind: "worker", needs: [] },
  ],
};

// web needs the api, which needs the db.
const CHAINED: RunManifest = {
  ...MANIFEST,
  components: [
    ...MANIFEST.components.map((c) => (c.name === "api" ? { ...c, needs: ["db"] } : c)),
    { name: "db", path: "db", port: 5432, serve: "npm run db", reloads: false, services: [], kind: null, needs: [] },
  ],
};
const storedApps = (ctx: Ctx) => createAppSettingsRepository(ctx.db).read("apps");

const listOf = async (ctx: Ctx) => appsResponseSchema.parse((await request(ctx.app).get("/v1/apps").expect(200)).body).apps;
const started = (ctx: Ctx) => ctx.servers.starts.map((s) => [fwd(s.root), s.names]);
const stopped = (ctx: Ctx) => ctx.servers.stops.map((s) => [fwd(s.root), s.names]);

describe("apps routes", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  describe("GET /v1/apps", () => {
    it("lists the fronts with a serve command of each base checkout only, never a worktree's nor a project without selo.yaml", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web", { worktrees: ["export-pdf"], manifest: WITH_ADMIN });
      ctx.seed.project(buildProjectFile({ root: fwd(ctx.code.repo("ledger-api")), manifest: { name: "ledger-api" } }));

      // Act
      const apps = await listOf(ctx);

      // Assert
      expect(apps.map((a) => [a.projectId, a.component])).toEqual([
        [id, "web"],
        [id, "admin"],
      ]);
    });

    it("shows none by default, each named by default and undescribed, with its state, url and start time", async () => {
      // Arrange
      const { root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173)]));

      // Act
      const [web] = await listOf(ctx);

      // Assert
      expect(web).toMatchObject({ projectName: "atelier-web", component: "web", name: null, description: null, isShown: false, state: "running", url: "http://localhost:5173", startedAt: "2026-01-01T09:00:01.000Z", isLocked: false, stopSession: null });
    });

    it("drops a gone app's settings at read, keeping the others", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      await request(ctx.app).put(`/v1/apps/${id}/admin/settings`).send({ isShown: true }).expect(200);
      await request(ctx.app).put(`/v1/apps/${id}/web/settings`).send({ isShown: true }).expect(200);
      ctx.servers.manifest(root, MANIFEST);

      // Act
      const apps = await listOf(ctx);

      // Assert
      expect(apps.map((a) => [a.component, a.isShown])).toEqual([["web", true]]);
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toEqual({ [id]: { web: { isShown: true } } });
    });

    it("keeps an app's settings while its project's manifest cannot be read", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      await request(ctx.app).put(`/v1/apps/${id}/web/settings`).send({ isShown: true }).expect(200);
      rmSync(join(root, "selo.yaml"));

      // Act
      await request(ctx.app).get("/v1/apps");

      // Assert
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toEqual({ [id]: { web: { isShown: true } } });
    });

    it("drops the settings of a project gone from the project list", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");
      await request(ctx.app).put(`/v1/apps/${id}/web/settings`).send({ isShown: true }).expect(200);
      await createAppSettingsRepository(ctx.db).write("apps", { [id]: { web: { isShown: true } }, gone: { web: { isShown: true, name: "Ancienne" } } });

      // Act
      await listOf(ctx);

      // Assert
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toEqual({ [id]: { web: { isShown: true } } });
    });

    it("reads the worktree that holds the project's fixed ports", async () => {
      // Arrange
      const { root, worktrees } = seedProject(ctx, "harbor", { worktrees: ["menus"], manifest: { ...MANIFEST, fixedPorts: true } });
      writeRecord(root, "slots", "0", liveSlot(worktrees[0] ?? "", 0, [entry("api", 3000)]));

      // Act
      const [web] = await listOf(ctx);

      // Assert
      expect(web?.heldBy).toEqual({ branch: "claude/menus", components: ["api"] });
    });
  });

  describe("PUT /v1/apps/{project}/{component}/settings", () => {
    it("saves whether it shows, its name and its description, trimmed, an empty one giving the default back", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");
      const path = `/v1/apps/${id}/web/settings`;

      // Act
      const saved = await request(ctx.app).put(path).send({ isShown: true, name: "  Boutique  ", description: " La boutique en ligne " });
      const cleared = await request(ctx.app).put(path).send({ name: "" });

      // Assert
      expect(appSchema.parse(saved.body)).toMatchObject({ isShown: true, name: "Boutique", description: "La boutique en ligne" });
      expect(appSchema.parse(cleared.body)).toMatchObject({ isShown: true, name: null, description: "La boutique en ligne" });
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toEqual({ [id]: { web: { isShown: true, description: "La boutique en ligne" } } });
    });

    it.each([
      ["a name over 60 characters", { name: "x".repeat(61) }],
      ["a description over 140 characters", { description: "x".repeat(141) }],
      ["a shown that is not a boolean", { isShown: "yes" }],
    ])("refuses %s", async (_case, body) => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).put(`/v1/apps/${id}/web/settings`).send(body);

      // Assert
      expect(res.status).toBe(400);
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toBeUndefined();
    });

    it.each([
      ["a component that is no front", "api"],
      ["an unknown component", "nope"],
    ])("answers 404 for %s", async (_case, component) => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).put(`/v1/apps/${id}/${component}/settings`).send({ isShown: true });

      // Assert
      expect(res.status).toBe(404);
    });

    it("answers 404 for an unknown project", async () => {
      // Act
      const res = await request(ctx.app).put("/v1/apps/nope/web/settings").send({ isShown: true });

      // Assert
      expect(res.status).toBe(404);
    });

    it("keeps a save made while a read drops a gone app's settings", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      await request(ctx.app).put(`/v1/apps/${id}/admin/settings`).send({ isShown: true }).expect(200);
      ctx.servers.manifest(root, MANIFEST);

      // Act
      await Promise.all([request(ctx.app).get("/v1/apps").expect(200), request(ctx.app).put(`/v1/apps/${id}/web/settings`).send({ name: "Boutique" }).expect(200)]);

      // Assert
      expect(await storedApps(ctx)).toEqual({ [id]: { web: { name: "Boutique" } } });
    });

    it("refuses a write from another origin (hostGuard)", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).put(`/v1/apps/${id}/web/settings`).set("Origin", "https://evil.example").send({ isShown: true });

      // Assert
      expect(res.status).toBe(403);
      expect(await createAppSettingsRepository(ctx.db).read("apps")).toBeUndefined();
    });
  });

  describe("GET /v1/apps/{project}/{component}/frame", () => {
    // `apps` FR-07: a real app on the loopback, answering with the headers each test sets.
    let headers: Record<string, string | string[]> = {};
    let hits = 0;
    let appUrl = "";
    const server = createServer((_req, res) => {
      hits += 1;
      res.writeHead(200, { "content-type": "text/html", ...headers });
      res.end("<p>app</p>");
    });

    beforeAll(async () => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      appUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });
    afterAll(async () => {
      await new Promise((resolve) => server.close(resolve));
    });
    beforeEach(() => {
      headers = {};
      hits = 0;
    });

    const frameOf = async (h: Record<string, string | string[]>, url = appUrl) => {
      headers = h;
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173, { url })]));
      return request(ctx.app).get(`/v1/apps/${id}/web/frame`);
    };

    it.each([
      ["no framing header", {}],
      ["frame-ancestors *", { "content-security-policy": "default-src 'self'; frame-ancestors *" }],
      ["a CSP without frame-ancestors", { "content-security-policy": "default-src 'self'" }],
      ["frame-ancestors * overriding X-Frame-Options", { "content-security-policy": "frame-ancestors *", "x-frame-options": "DENY" }],
    ])("says an app with %s can be embedded", async (_case, h) => {
      // Act
      const res = await frameOf(h);

      // Assert
      expect(res.status).toBe(200);
      expect(appFrameSchema.parse(res.body)).toEqual({ isEmbeddable: true });
      expect(hits).toBe(1);
    });

    it.each([
      ["X-Frame-Options DENY", { "x-frame-options": "DENY" }],
      ["X-Frame-Options sameorigin", { "x-frame-options": "sameorigin" }],
      ["frame-ancestors 'none'", { "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }],
      ["frame-ancestors 'self'", { "content-security-policy": "frame-ancestors 'self' http://localhost:4000" }],
      ["both, as a helmet app sends them", { "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'" }],
      ["two policies, one of them refusing", { "content-security-policy": ["frame-ancestors *", "frame-ancestors 'none'"] }],
    ])("says an app sending %s refuses to be embedded", async (_case, h) => {
      // Act
      const res = await frameOf(h);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: false });
    });

    it("says an app that does not answer can be embedded, the frame showing what the browser gets", async () => {
      // Arrange
      const closed = createServer();
      await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${String((closed.address() as AddressInfo).port)}`;
      await new Promise((resolve) => closed.close(resolve));

      // Act
      const res = await frameOf({}, url);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: true });
    });

    it("says an app that accepts the connection but never answers can be embedded, once the check gives up", async () => {
      // Arrange
      const silent = createServer(() => undefined);
      await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${String((silent.address() as AddressInfo).port)}`;

      try {
        // Act
        const res = await frameOf({}, url);

        // Assert
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ isEmbeddable: true });
      } finally {
        silent.closeAllConnections();
        await new Promise((resolve) => silent.close(resolve));
      }
    });

    it.each([
      ["a component that is no front", "api"],
      ["an unknown component", "nope"],
    ])("answers 404 for %s", async (_case, component) => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).get(`/v1/apps/${id}/${component}/frame`);

      // Assert
      expect(res.status).toBe(404);
      expect(hits).toBe(0);
    });

    it("answers 404 for an unknown project", async () => {
      // Act
      const res = await request(ctx.app).get("/v1/apps/nope/web/frame");

      // Assert
      expect(res.status).toBe(404);
    });
  });

  describe("POST /v1/apps/{project}/{component}/start", () => {
    it("starts the app and the components it needs that do not run, on the base checkout", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { worktrees: ["export-pdf"] });

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`);

      // Assert
      expect(res.status).toBe(204);
      expect(started(ctx)).toEqual([[root, ["web", "api"]]]);
    });

    it("starts the needs of its needs too", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: CHAINED });

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/start`).expect(204);

      // Assert
      expect(started(ctx)).toEqual([[root, ["web", "api", "db"]]]);
      expect(await storedApps(ctx)).toBeUndefined();
    });

    it("starts a running app again alone, its needs running", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173)]));

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`);

      // Assert
      expect(res.status).toBe(204);
      expect(started(ctx)).toEqual([[root, ["web"]]]);
      expect(await storedApps(ctx)).toBeUndefined();
    });

    it("leaves a need that already runs out of the start", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/start`).expect(204);

      // Assert
      expect(started(ctx)).toEqual([[root, ["web"]]]);
    });

    it("refuses a start whose fixed port another program holds, starting nothing", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web", { manifest: { ...MANIFEST, fixedPorts: true } });
      ctx.servers.listen({ port: 5173, pid: 777, name: "java.exe", path: "C:/jdk/bin/java.exe", commandLine: null });

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`);

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "port_held", held: { port: 5173, program: "java.exe", pid: 777 } });
      expect(ctx.servers.starts).toEqual([]);
    });

    it("refuses a start while a worktree holds the project's fixed ports", async () => {
      // Arrange
      const { id, root, worktrees } = seedProject(ctx, "harbor", { worktrees: ["menus"], manifest: { ...MANIFEST, fixedPorts: true } });
      writeRecord(root, "slots", "0", liveSlot(worktrees[0] ?? "", 0, [entry("api", 3000)]));

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`);

      // Assert
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: "fixed_ports_held", heldBy: { branch: "claude/menus", components: ["api"] } });
      expect(ctx.servers.starts).toEqual([]);
    });

    it("gives the run's failure as its reason", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");
      ctx.servers.answerStart(() => Promise.reject(new AppError(502, "server_start_failed", "Error: Cannot find module 'vite'")));

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`);

      // Assert
      expect(res.status).toBe(502);
      expect(res.body).toMatchObject({ code: "server_start_failed", detail: "Error: Cannot find module 'vite'" });
    });

    it("refuses to start or stop an app whose demo runs, and reads it locked", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5181, { mode: "demo" })]));

      // Act
      const [web] = await listOf(ctx);
      const start = await request(ctx.app).post(`/v1/apps/${id}/web/start`);
      const stop = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({});

      // Assert
      expect(web?.isLocked).toBe(true);
      expect([start.status, start.body.code, stop.status, stop.body.code]).toEqual([409, "server_locked", 409, "server_locked"]);
      expect([ctx.servers.starts, ctx.servers.stops]).toEqual([[], []]);
    });

    it("reads an app « Lancé ailleurs » locked", async () => {
      // Arrange
      const { root } = seedProject(ctx, "atelier-web");
      ctx.servers.listen({ port: 5173, pid: 4242, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/web/node_modules/vite/bin/vite.js` });

      // Act
      const [web] = await listOf(ctx);

      // Assert
      expect(web).toMatchObject({ state: "running", isLocked: true });
    });

    it("answers 404 for an unknown project", async () => {
      // Arrange
      seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post("/v1/apps/nope/web/start");

      // Assert
      expect(res.status).toBe(404);
      expect(ctx.servers.starts).toEqual([]);
    });

    it("refuses a start from another origin (hostGuard)", async () => {
      // Arrange
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/start`).set("Origin", "https://evil.example");

      // Assert
      expect(res.status).toBe(403);
      expect(ctx.servers.starts).toEqual([]);
    });
  });

  describe("POST /v1/apps/{project}/{component}/stop", () => {
    it("stops the app and the needs no other running component needs", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173)]));

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({});

      // Assert
      expect(res.status).toBe(204);
      expect(stopped(ctx)).toEqual([[root, ["web", "api"]]]);
    });

    it("stops the needs of its needs too", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: CHAINED });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173), entry("db", 5432)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web", "api", "db"]]]);
      expect(await storedApps(ctx)).toBeUndefined();
    });

    it("stops a stopped app alone, its needs not running", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({});

      // Assert
      expect(res.status).toBe(204);
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
      expect(await storedApps(ctx)).toBeUndefined();
    });

    it("leaves a need whose demo runs out of the stop", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { mode: "demo" }), entry("web", 5173)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
    });

    it("leaves a need « Lancé ailleurs » out of the stop", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173)]));
      ctx.servers.listen({ port: 3000, pid: 4242, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/api/server.js` });

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
    });

    it("keeps a need another running component of the checkout still uses", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173), entry("admin", 5174)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
    });

    it("asks first when a server it would stop belongs to an open session, then stops on the confirmation", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      const session = buildSessionFile({ root, status: "live" });
      ctx.seed.session(session);
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000, { startedBy: { kind: "session", sessionId: session.sessionId } }), entry("web", 5173)]));

      // Act
      const [web] = await listOf(ctx);
      const refused = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({});
      const stopsAfterRefusal = ctx.servers.stops.length;
      const confirmed = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).send({ isConfirmed: true });

      // Assert
      expect(web?.stopSession).toMatchObject({ component: "api", sessionId: session.sessionId });
      expect([refused.status, refused.body.code]).toEqual([409, "session_server"]);
      expect(stopsAfterRefusal).toBe(0);
      expect(confirmed.status).toBe(204);
      expect(stopped(ctx)).toEqual([[root, ["web", "api"]]]);
    });
  });
});
