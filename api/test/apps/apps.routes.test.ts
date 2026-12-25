import { rmSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Duplex } from "node:stream";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isLoopbackUrl, PROXY_FRAME_ANCESTORS, withoutFrameRefusal } from "../../src/features/apps/apps.proxy.js";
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
    let seen: IncomingHttpHeaders = {};
    const server = createServer((req, res) => {
      hits += 1;
      seen = req.headers;
      const moved: Record<string, string> = { "/moved": `${appUrl}/home`, "/alias": `${appUrl.replace("127.0.0.1", "localhost")}/home`, "/away": `http://localhost.evil.example:${new URL(appUrl).port}/x` };
      if (req.url !== undefined && req.url in moved) res.writeHead(302, { location: moved[req.url] });
      else res.writeHead(200, { "content-type": "text/html", ...headers });
      res.end("<p>app</p>");
    });

    beforeAll(async () => {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      appUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    });
    afterAll(async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    });
    beforeEach(() => {
      headers = {};
      hits = 0;
      seen = {};
    });

    const frameOf = async (h: Record<string, string | string[]>, url = appUrl, extra: object = {}) => {
      headers = h;
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173, { url, ...extra })]));
      return request(ctx.app).get(`/v1/apps/${id}/web/frame`);
    };
    const HELMET = { "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'" };
    const proxyOf = async () => {
      const res = await frameOf(HELMET);
      const port = appFrameSchema.parse(res.body).proxyPort;
      if (port === null) throw new Error("no proxy");
      return { port, proxy: `http://127.0.0.1:${String(port)}` };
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
      expect(appFrameSchema.parse(res.body)).toEqual({ isEmbeddable: true, proxyPort: null });
      expect(hits).toBe(1);
    });

    it.each([
      ["X-Frame-Options DENY", { "x-frame-options": "DENY" }],
      ["X-Frame-Options sameorigin", { "x-frame-options": "sameorigin" }],
      ["frame-ancestors 'none'", { "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }],
      ["frame-ancestors 'self'", { "content-security-policy": "frame-ancestors 'self' http://localhost:4000" }],
      ["both, as a helmet app sends them", { "x-frame-options": "DENY", "content-security-policy": "default-src 'self'; frame-ancestors 'none'; base-uri 'none'" }],
      ["two policies, one of them refusing", { "content-security-policy": ["frame-ancestors *", "frame-ancestors 'none'"] }],
    ])("says an app sending %s refuses to be embedded, and gives the proxy that shows it", async (_case, h) => {
      // Act
      const res = await frameOf(h);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: false, proxyPort: expect.any(Number) as number });
    });

    it.each([
      ["started by a session", { startedBy: { kind: "session", sessionId: "s-1" } }],
      ["started from a terminal", { startedBy: { kind: "terminal" } }],
      ["whose demo runs", { mode: "demo" }],
    ])("gives no proxy to a refusing app %s: its refusal stays", async (_case, extra) => {
      // Act
      const res = await frameOf(HELMET, appUrl, extra);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: false, proxyPort: null });
    });

    it("serves the refusing app through its proxy without X-Frame-Options nor frame-ancestors, its other headers kept", async () => {
      // Arrange
      const { proxy } = await proxyOf();

      // Act
      const res = await request(proxy).get("/page?x=1");

      // Assert
      expect(res.status).toBe(200);
      expect(res.text).toBe("<p>app</p>");
      expect(res.headers["x-frame-options"]).toBeUndefined();
      expect(res.headers["content-security-policy"]).toBe(`default-src 'self'; base-uri 'none', ${PROXY_FRAME_ANCESTORS}`);
      expect(res.headers["content-type"]).toBe("text/html");
      expect(seen.host).toBe(new URL(appUrl).host);
    });

    it("keeps one proxy per app, asked again", async () => {
      // Act
      const first = await proxyOf();
      const second = await proxyOf();

      // Assert
      expect(second.port).toBe(first.port);
    });

    it("gives the app its own origin for a request of the proxied page, and any other page's as it came", async () => {
      // Arrange
      const { proxy } = await proxyOf();

      // Act
      await request(proxy).post("/api/x").set("Origin", proxy).set("Referer", `${proxy}/page`).send({});
      const own = { origin: seen.origin, referer: seen.referer };
      await request(proxy).post("/api/x").set("Origin", "http://evil.example").send({});

      // Assert
      expect(own).toEqual({ origin: appUrl, referer: `${appUrl}/page` });
      expect(seen.origin).toBe("http://evil.example");
    });

    it("refuses a request whose Host is no loopback name, the app never reached", async () => {
      // Arrange
      const { proxy } = await proxyOf();
      hits = 0;

      // Act
      const res = await request(proxy).get("/").set("Host", "evil.example");

      // Assert
      expect(res.status).toBe(403);
      expect(hits).toBe(0);
    });

    it.each([
      ["the app's own address", "/moved", (proxy: string) => `${proxy}/home`],
      ["the app under another loopback name", "/alias", (proxy: string) => `${proxy}/home`],
      ["a site whose name only starts like the app's", "/away", () => `http://localhost.evil.example:${new URL(appUrl).port}/x`],
    ])("keeps a redirect to %s where it belongs", async (_case, path, expected) => {
      // Arrange
      const { proxy } = await proxyOf();

      // Act
      const res = await request(proxy).get(path).redirects(0);

      // Assert
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(expected(proxy));
    });

    it("closes the proxy once the app stops from « Apps »", async () => {
      // Arrange
      const { port } = await proxyOf();
      const { id } = seedProject(ctx, "atelier-web");

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({}).expect(204);

      // Assert
      await expect(fetch(`http://127.0.0.1:${String(port)}/`)).rejects.toThrow();
    });

    it("refuses and closes a proxy whose app stopped elsewhere, never serving whatever answers on its port now", async () => {
      // Arrange
      const { port } = await proxyOf();
      const { root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, []));
      ctx.servers.listen({ port: new URL(appUrl).port === "" ? 80 : Number(new URL(appUrl).port), pid: 4242, name: "other.exe", path: "C:/other.exe", commandLine: null });
      hits = 0;

      // Act
      const res = await request(`http://127.0.0.1:${String(port)}`).get("/");

      // Assert
      expect(res.status).toBe(403);
      expect(hits).toBe(0);
      await expect(fetch(`http://127.0.0.1:${String(port)}/`)).rejects.toThrow();
    });

    it("gives no proxy to an app « Lancé ailleurs » that refuses", async () => {
      // Arrange
      const appPort = Number(new URL(appUrl).port);
      const manifest = { ...MANIFEST, components: MANIFEST.components.map((c) => (c.name === "web" ? { ...c, port: appPort } : c)) };
      const { id, root } = seedProject(ctx, "atelier-web", { manifest });
      ctx.servers.listen({ port: appPort, pid: 4242, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/web/server.js` });
      headers = HELMET;

      // Act
      const res = await request(ctx.app).get(`/v1/apps/${id}/web/frame`);

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: false, proxyPort: null });
    });

    it("gives no proxy to a refusing app whose address is no loopback one", async () => {
      // Act
      const res = await frameOf(HELMET, appUrl.replace("127.0.0.1", "0.0.0.0"));

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ isEmbeddable: false, proxyPort: null });
    });

    it("forwards a WebSocket both ways, the app seeing its own Host", async () => {
      // Arrange
      const echo = (socket: Duplex) => {
        socket.on("data", (chunk: Buffer) => socket.write(`echo:${chunk.toString()}`));
        socket.on("end", () => socket.destroy());
      };
      server.on("upgrade", (req, socket) => {
        seen = req.headers;
        socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
        echo(socket);
      });
      const { port } = await proxyOf();

      try {
        // Act
        const reply = await new Promise<{ status: number | undefined; text: string }>((resolve, reject) => {
          const req = httpRequest({ host: "127.0.0.1", port, path: "/hmr", headers: { connection: "Upgrade", upgrade: "websocket" } });
          req.on("upgrade", (res, socket) => {
            socket.once("data", (chunk: Buffer) => {
              resolve({ status: res.statusCode, text: chunk.toString() });
              socket.destroy();
            });
            socket.write("ping");
          });
          req.on("error", reject);
          req.end();
        });

        // Assert
        expect(reply).toEqual({ status: 101, text: "echo:ping" });
        expect(seen.host).toBe(new URL(appUrl).host);
      } finally {
        server.removeAllListeners("upgrade");
      }
    });

    it("answers 502 through the proxy once the app stops answering", async () => {
      // Arrange
      const gone = createServer((_req, res) => {
        res.writeHead(200, HELMET).end();
      });
      await new Promise<void>((resolve) => gone.listen(0, "127.0.0.1", resolve));
      const url = `http://127.0.0.1:${String((gone.address() as AddressInfo).port)}`;
      const { proxyPort } = appFrameSchema.parse((await frameOf(HELMET, url)).body);
      await new Promise((resolve) => gone.close(resolve));

      // Act
      const res = await request(`http://127.0.0.1:${String(proxyPort)}`).get("/");

      // Assert
      expect(res.status).toBe(502);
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
      expect(res.body).toEqual({ isEmbeddable: true, proxyPort: null });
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
        expect(res.body).toEqual({ isEmbeddable: true, proxyPort: null });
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
      const stop = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({});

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
    it("refuses a request no page sent", async () => {
      // Act
      await request(ctx.app).post("/v1/apps/any/web/stop").send({}).expect(403);

      // Assert
      expect(ctx.servers.stops).toEqual([]);
    });

    it("stops the app and the needs no other running component needs", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173)]));

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({});

      // Assert
      expect(res.status).toBe(204);
      expect(stopped(ctx)).toEqual([[root, ["web", "api"]]]);
    });

    it("stops the needs of its needs too", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: CHAINED });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173), entry("db", 5432)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web", "api", "db"]]]);
      expect(await storedApps(ctx)).toBeUndefined();
    });

    it("stops a stopped app alone, its needs not running", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");

      // Act
      const res = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({});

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
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
    });

    it("leaves a need « Lancé ailleurs » out of the stop", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web");
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173)]));
      ctx.servers.listen({ port: 3000, pid: 4242, name: "node.exe", path: "C:/Program Files/nodejs/node.exe", commandLine: `node ${root}/api/server.js` });

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({}).expect(204);

      // Assert
      expect(stopped(ctx)).toEqual([[root, ["web"]]]);
    });

    it("keeps a need another running component of the checkout still uses", async () => {
      // Arrange
      const { id, root } = seedProject(ctx, "atelier-web", { manifest: WITH_ADMIN });
      writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("api", 3000), entry("web", 5173), entry("admin", 5174)]));

      // Act
      await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({}).expect(204);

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
      const refused = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({});
      const stopsAfterRefusal = ctx.servers.stops.length;
      const confirmed = await request(ctx.app).post(`/v1/apps/${id}/web/stop`).set("Origin", "http://127.0.0.1:5173").send({ isConfirmed: true });

      // Assert
      expect(web?.stopSession).toMatchObject({ component: "api", sessionId: session.sessionId });
      expect([refused.status, refused.body.code]).toEqual([409, "session_server"]);
      expect(stopsAfterRefusal).toBe(0);
      expect(confirmed.status).toBe(204);
      expect(stopped(ctx)).toEqual([[root, ["web", "api"]]]);
    });
  });
});

describe("frame proxy helpers", () => {
  it.each([
    ["http://localhost:4322", true],
    ["http://127.0.0.1:4322/x", true],
    ["http://127.1.2.3:80", true],
    ["http://[::1]:4322", true],
    ["http://192.168.1.10:4322", false],
    ["http://localhost.evil.example", false],
    ["https://example.com", false],
    ["not a url", false],
  ])("reads %s as loopback: %s", (url, expected) => {
    expect(isLoopbackUrl(url)).toBe(expected);
  });

  it.each([
    ["frame-ancestors alone", "frame-ancestors 'none'", PROXY_FRAME_ANCESTORS],
    ["the directive among others", "default-src 'self'; FRAME-ANCESTORS 'self'; base-uri 'none'", `default-src 'self'; base-uri 'none', ${PROXY_FRAME_ANCESTORS}`],
    ["two policies", "frame-ancestors 'none', script-src 'self'; frame-ancestors 'self'", `script-src 'self', ${PROXY_FRAME_ANCESTORS}`],
    ["no frame-ancestors", "default-src 'self'", `default-src 'self', ${PROXY_FRAME_ANCESTORS}`],
  ])("replaces frame-ancestors with the loopback's alone in %s", (_case, csp, expected) => {
    expect(withoutFrameRefusal({ "content-security-policy": csp, "x-frame-options": "DENY", "x-other": "kept" })).toEqual({ "content-security-policy": expected, "x-other": "kept" });
  });

  it("limits who frames an app that sent X-Frame-Options alone", () => {
    expect(withoutFrameRefusal({ "x-frame-options": "DENY" })).toEqual({ "content-security-policy": PROXY_FRAME_ANCESTORS });
  });
});

describe("a frame proxy that cannot open", () => {
  let ctx: Ctx;
  const app = createServer((_req, res) => {
    res.writeHead(200, { "x-frame-options": "DENY" }).end();
  });

  beforeAll(async () => {
    ctx = await createTestContext({ appFrameProxies: { portFor: () => Promise.reject(new Error("EADDRINUSE")), close: () => undefined } });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  });
  afterAll(async () => {
    await new Promise((resolve) => app.close(resolve));
  });

  it("keeps the refusal", async () => {
    // Arrange
    const { id, root } = seedProject(ctx, "atelier-web");
    writeRecord(root, "slots", "0", liveSlot(root, 0, [entry("web", 5173, { url: `http://127.0.0.1:${String((app.address() as AddressInfo).port)}` })]));

    // Act
    const res = await request(ctx.app).get(`/v1/apps/${id}/web/frame`);

    // Assert
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isEmbeddable: false, proxyPort: null });
  });
});
