import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { bindPort } from "../../src/shared/listen.js";

const HOST = "127.0.0.1";
const servers: Server[] = [];

async function bound(port = 0) {
  const bind = await bindPort(port, HOST);
  servers.push(bind.server);
  return { ...bind, port: (bind.server.address() as AddressInfo).port };
}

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
