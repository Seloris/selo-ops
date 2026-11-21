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
      built: { api: null, web: null, installer: null },
      phoneUrl: null,
    });
  });

  // `app` FR-30: the address a phone opens, the first allowed name served by `tailscale serve` over HTTPS.
  it("gives the phone's address from the first allowed name", async () => {
    // Arrange
    const phone = await createTestContext({ allowedHosts: ["my-pc.tail1234.ts.net", "other.ts.net"] });

    // Act
    const res = await request(phone.app).get("/health");

    // Assert
    expect(healthResponseSchema.parse(res.body).phoneUrl).toBe("https://my-pc.tail1234.ts.net");
  });

  // `app` FR-27: what the rebuild on landing last built, read on each request, for the update badge.
  describe("the built versions", () => {
    const built = async () => healthResponseSchema.parse((await request(ctx.app).get("/health").expect(200)).body).built;

    it("gives the versions the rebuild recorded for the API and the interface", async () => {
      // Arrange
      ctx.seed.buildState(JSON.stringify({ api: "822244f", web: "4f83ee3", versions: { api: "0.61", web: "0.62", desktop: "0.61" }, pending: {} }));

      // Act, Assert
      expect(await built()).toEqual({ api: "0.61", web: "0.62", installer: null });
    });

    it("gives no version without a state file, with an unreadable one, or for a version of another shape", async () => {
      // Act
      const absent = await built();
      ctx.seed.buildState('{ "versions": {');
      const unreadable = await built();
      ctx.seed.buildState(JSON.stringify({ versions: { api: "0.61.2", web: 61 } }));
      const malformed = await built();
      ctx.seed.buildState(JSON.stringify({ api: "822244f", web: "4f83ee3" }));
      const older = await built();

      // Assert
      for (const versions of [absent, unreadable, malformed, older]) expect(versions).toEqual({ api: null, web: null, installer: null });
    });

    it("gives the newest installer of dist/ by numeric version, ignoring other files", async () => {
      // Arrange
      ctx.seed.installer("Selo Ops_0.9.0_x64_en-US.msi");
      ctx.seed.installer("Selo Ops_0.10.0_x64_en-US.msi");
      ctx.seed.installer("Selo Ops_0.2.0_x64_en-US.msi");
      ctx.seed.installer("Selo Ops_1.0.0_x64_en-US.msi.tmp");
      ctx.seed.installer("Other_9.9.0_x64_en-US.msi");
      ctx.seed.installer("notes.txt");

      // Act, Assert
      expect((await built()).installer).toBe("0.10");
    });

    it("compares the major first", async () => {
      // Arrange
      ctx.seed.installer("Selo Ops_0.60.0_x64_en-US.msi");
      ctx.seed.installer("Selo Ops_1.0.0_x64_en-US.msi");

      // Act, Assert
      expect((await built()).installer).toBe("1.0");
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
