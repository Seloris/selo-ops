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

  // The phone mode is saved with the settings (`PATCH /v1/settings`), no longer on its own.
  it("has no PUT any more", async () => {
    // Act
    const res = await request(ctx.app).put("/v1/remote").send({ phone: true });

    // Assert
    expect(res.status).toBe(404);
    expect(ctx.written.remote()).toBeNull();
  });
});
