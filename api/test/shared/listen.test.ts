import type { AddressInfo, Server as NetServer } from "node:net";
import type { Server } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { bindPort, lockDataDir } from "../../src/shared/listen.js";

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
