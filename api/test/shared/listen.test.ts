import type { AddressInfo, Server as NetServer } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { bindLoopback, bindPort, lockDataDir } from "../../src/shared/listen.js";
import { createTestContext } from "../setup.js";

const HOST = "127.0.0.1";
const servers: (Server | NetServer)[] = [];

async function bound(port = 0) {
  const bind = await bindPort(port, HOST);
  servers.push(bind.server);
  return { ...bind, port: (bind.server.address() as AddressInfo).port };
}

async function locked(dataDir: string) {
  const lock = await lockDataDir(dataDir);
  servers.push(lock);
  return lock;
}

const folder = () => join(mkdtempSync(join(tmpdir(), "selo-ops-lock-")), "pglite");

afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((resolve) => s.close(resolve))));
});

describe("bindPort", () => {
  it("refuses a port another API already holds, so that a second one never opens the database", async () => {
    // Arrange
    const first = await bound();

    // Act
    const second = bindPort(first.port, HOST);

    // Assert
    await expect(second).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it("answers 503 until the app is served, then the app answers", async () => {
    // Arrange
    const { port, serve } = await bound();

    // Act
    const before = await fetch(`http://${HOST}:${String(port)}/v1/health`);
    serve((_req, res) => res.writeHead(200).end("ok"));
    const after = await fetch(`http://${HOST}:${String(port)}/v1/health`);

    // Assert
    expect(before.status).toBe(503);
    expect(after.status).toBe(200);
    expect(await after.text()).toBe("ok");
  });
});

// `desktop` BR-04: the phone's port, `localhost` whichever address `tailscale serve` reaches it on.
describe("bindLoopback", () => {
  const freePort = async () => {
    const { server, port } = await bound();
    await new Promise((resolve) => server.close(resolve));
    return port;
  };

  it("answers on both loopback addresses, 503 until the app is served", async () => {
    // Arrange
    const port = await freePort();
    const phone = await bindLoopback(port);
    servers.push(...phone.servers);
    const statuses = () => Promise.all([HOST, "[::1]"].map(async (host) => (await fetch(`http://${host}:${String(port)}/`)).status));

    // Act
    const before = await statuses();
    phone.serve((_req, res) => res.writeHead(200).end("ok"));
    const after = await statuses();

    // Assert
    expect(before).toEqual([503, 503]);
    expect(after).toEqual([200, 200]);
    expect(phone.servers.map((server) => (server.address() as AddressInfo).address).sort()).toEqual(["127.0.0.1", "::1"]);
  });

  it.each(["127.0.0.1", "::1"])("refuses a port another program holds on %s", async (host) => {
    // Arrange
    const port = await freePort();
    servers.push((await bindPort(port, host)).server);

    // Act
    const phone = bindLoopback(port);

    // Assert
    await expect(phone).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it("keeps the first port's guards: the same names answered, the same origins refused", async () => {
    // Arrange
    const { app } = await createTestContext({ allowedHosts: ["my-pc.tail1234.ts.net"] });
    const first = await bound();
    const phone = await bindLoopback(await freePort());
    servers.push(...phone.servers);
    first.serve(app);
    phone.serve(app);

    for (const server of [first.server, ...phone.servers]) {
      // Act
      const get = async (host: string) => (await request(server).get("/health").set("Host", host)).status;
      const write = async (origin: string) => (await request(server).post("/v1/nothing").set("Host", "my-pc.tail1234.ts.net").set("Origin", origin)).status;

      // Assert
      expect(await get("my-pc.tail1234.ts.net")).toBe(200);
      expect(await get("localhost:4901")).toBe(200);
      expect(await get("evil.example")).toBe(403);
      expect(await write("https://my-pc.tail1234.ts.net")).toBe(404);
      expect(await write("https://evil.example")).toBe(403);
    }
  });
});

describe("lockDataDir", () => {
  it("refuses a data folder another API holds, whatever its port, so that the second one never opens it", async () => {
    // Arrange
    const dataDir = folder();
    await locked(dataDir);

    // Act
    const second = lockDataDir(`${dataDir}/../pglite`);

    // Assert
    await expect(second).rejects.toMatchObject({ code: "EADDRINUSE" });
  });

  it("takes another data folder, and the same one again once its holder let it go", async () => {
    // Arrange
    const dataDir = folder();
    const first = await lockDataDir(dataDir);
    await locked(folder());

    // Act
    await new Promise((resolve) => first.close(resolve));
    const again = locked(dataDir);

    // Assert
    await expect(again).resolves.toBeDefined();
  });
});
