import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readVersion } from "../../src/features/health/health.routes.js";
import { healthResponseSchema } from "../../src/features/health/health.schema.js";
import { createTestContext } from "../setup.js";

describe("GET /health", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  it("returns ok with the current time and the repository's version", async () => {
    // Arrange
    ctx.clock.set("2026-10-17T12:00:00.000Z");

    // Act
    const res = await request(ctx.app).get("/health");

    // Assert
    expect(res.status).toBe(200);
    expect(healthResponseSchema.parse(res.body)).toEqual({
      status: "ok",
      time: "2026-10-17T12:00:00.000Z",
      version: readFileSync(new URL("../../../VERSION", import.meta.url), "utf8").trim(),
    });
  });

  it("reads no version from a missing or malformed VERSION file", () => {
    // Arrange
    const dir = mkdtempSync(join(tmpdir(), "selo-ops-version-"));
    writeFileSync(join(dir, "VERSION"), "0.5.1\n");

    // Act
    const missing = readVersion(pathToFileURL(join(dir, "NONE")));
    const malformed = readVersion(pathToFileURL(join(dir, "VERSION")));

    // Assert
    expect(missing).toBeNull();
    expect(malformed).toBeNull();
  });
});
