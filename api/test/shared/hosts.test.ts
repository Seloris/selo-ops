import { hostname } from "node:os";
import express from "express";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { errorHandler } from "../../src/shared/errors.js";
import { hostGuard } from "../../src/shared/hosts.js";
import { createTestContext } from "../setup.js";

function appWith(extraHosts: string[] = []) {
  const app = express();
  app.use(hostGuard(extraHosts));
  app.all("/ping", (_req, res) => {
    res.json({ ok: true });
  });
  app.use(errorHandler);
  return app;
}

describe("hostGuard", () => {
  it.each(["localhost:5173", "127.0.0.1:3000", "[::1]:3000", "LOCALHOST", `${hostname().toUpperCase()}:5181`])("answers a request addressed to %s", async (host) => {
    // Act
    const res = await request(appWith()).get("/ping").set("Host", host);

    // Assert
    expect(res.status).toBe(200);
  });

  it.each(["evil.example", "localhost.", "0.0.0.0:3000"])("refuses a request addressed to %s, off the list", async (host) => {
    // Act
    const res = await request(appWith()).get("/ping").set("Host", host);

    // Assert
    expect(res.status).toBe(403);
    expect(res.type).toBe("application/problem+json");
  });

  it("answers a host the list adds, whatever its case and port", async () => {
    // Act
    const res = await request(appWith(["machine.tailnet.ts.net"])).get("/ping").set("Host", "Machine.Tailnet.ts.net:443");

    // Assert
    expect(res.status).toBe(200);
  });

  it("accepts a write with no Origin, a client that is no browser", async () => {
    // Act
    const res = await request(appWith()).post("/ping").set("Host", "localhost:3000");

    // Assert
    expect(res.status).toBe(200);
  });

  it.each(["http://localhost:5181", "http://127.0.0.1:5183", "https://machine.tailnet.ts.net"])("accepts a write from the page at %s", async (origin) => {
    // Act
    const res = await request(appWith(["machine.tailnet.ts.net"])).put("/ping").set("Host", "localhost:3000").set("Origin", origin);

    // Assert
    expect(res.status).toBe(200);
  });

  it.each(["https://evil.example", "null", "not a url"])("refuses a write from the origin %s", async (origin) => {
    // Act
    const res = await request(appWith()).post("/ping").set("Host", "localhost:3000").set("Origin", origin);

    // Assert
    expect(res.status).toBe(403);
  });

  it.each(["GET", "HEAD"] as const)("lets a %s through whatever its Origin", async (method) => {
    // Act
    const res = await request(appWith())[method === "GET" ? "get" : "head"]("/ping").set("Host", "localhost:3000").set("Origin", "https://evil.example");

    // Assert
    expect(res.status).toBe(200);
  });

  it("refuses a preflight from a foreign origin", async () => {
    // Act
    const res = await request(appWith()).options("/ping").set("Host", "localhost:3000").set("Origin", "https://evil.example");

    // Assert
    expect(res.status).toBe(403);
  });
});

describe("the API's host check", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  it("refuses every route addressed to a host off the list", async () => {
    // Act
    const res = await request(ctx.app).get("/health").set("Host", "evil.example");

    // Assert
    expect(res.status).toBe(403);
  });
});
