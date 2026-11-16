import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { remoteSchema } from "../../src/features/remote/remote.schema.js";
import { createTestContext } from "../setup.js";

// The phone mode (`session` BR-32): `remote.json` in the export's folder, a temporary one, written by Selo Ops alone.

describe("/v1/remote", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const read = async () => {
    const res = await request(ctx.app).get("/v1/remote");
    expect(res.status).toBe(200);
    return remoteSchema.parse(res.body);
  };

  describe("GET", () => {
    it("is off when the file is absent", async () => {
      expect(await read()).toEqual({ phone: false, at: null });
    });

    it("is off when the file is unreadable", async () => {
      // Arrange
      ctx.seed.remote("{ not json");

      // Act, Assert
      expect(await read()).toEqual({ phone: false, at: null });
    });

    it("is off when phone is anything but true", async () => {
      // Arrange
      ctx.seed.remote(JSON.stringify({ schemaVersion: 1, phone: "yes", at: "2026-01-01T00:00:00.000Z" }));

      // Act, Assert
      expect(await read()).toEqual({ phone: false, at: null });
    });

    it("is on, with when it was set, when phone is true", async () => {
      // Arrange
      ctx.seed.remote(JSON.stringify({ schemaVersion: 1, phone: true, at: "2026-01-01T00:00:00.000Z" }));

      // Act, Assert
      expect(await read()).toEqual({ phone: true, at: "2026-01-01T00:00:00.000Z" });
    });
  });

  describe("PUT", () => {
    it("writes the phone mode on, the folder created, and leaves no temp file", async () => {
      // Arrange
      ctx.clock.set("2026-11-16T10:00:00.000Z");

      // Act
      const res = await request(ctx.app).put("/v1/remote").send({ phone: true });

      // Assert
      expect(res.status).toBe(200);
      expect(remoteSchema.parse(res.body)).toEqual({ phone: true, at: "2026-11-16T10:00:00.000Z" });
      expect(ctx.written.remote()).toEqual({ schemaVersion: 1, phone: true, at: "2026-11-16T10:00:00.000Z" });
      expect(ctx.written.names()).toEqual(["remote.json"]);
      expect(await read()).toEqual({ phone: true, at: "2026-11-16T10:00:00.000Z" });
    });

    it("writes off as phone false, never deletes the file", async () => {
      // Arrange
      ctx.seed.remote(JSON.stringify({ schemaVersion: 1, phone: true, at: "2026-01-01T00:00:00.000Z" }));
      ctx.clock.set("2026-11-16T10:00:00.000Z");

      // Act
      const res = await request(ctx.app).put("/v1/remote").send({ phone: false });

      // Assert
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ phone: false, at: null });
      expect(ctx.written.remote()).toEqual({ schemaVersion: 1, phone: false, at: "2026-11-16T10:00:00.000Z" });
    });

    it("refuses a body without a boolean phone", async () => {
      // Act
      const res = await request(ctx.app).put("/v1/remote").send({ phone: "on" });

      // Assert
      expect(res.status).toBe(400);
      expect(ctx.written.remote()).toBeNull();
    });

    it("refuses a change sent by a page of a foreign origin", async () => {
      // Act
      const res = await request(ctx.app).put("/v1/remote").set("Origin", "https://evil.example").send({ phone: true });

      // Assert
      expect(res.status).toBe(403);
      expect(ctx.written.remote()).toBeNull();
    });
  });
});
