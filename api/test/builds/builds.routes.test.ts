import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { pendingBuildsSchema } from "../../src/features/builds/builds.schema.js";
import { createTestContext } from "../setup.js";

// `app` FR-22: the rebuild script's state file (`scripts/rebuild-dist.mjs`), a temporary one, read on each request.

describe("GET /v1/builds/pending", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const read = async () => {
    const res = await request(ctx.app).get("/v1/builds/pending");
    expect(res.status).toBe(200);
    return pendingBuildsSchema.parse(res.body);
  };

  it("has nothing pending when the file is absent", async () => {
    expect(await read()).toEqual({ pending: [] });
  });

  it("has nothing pending when every target built", async () => {
    // Arrange: the shape the script wrote before it recorded the blocked targets.
    ctx.seed.buildState(JSON.stringify({ api: "822244f125b237126fae450c39d325a1e6b454a5", web: "4f83ee3f813e24afad286cac5f392e0245639d98" }));

    // Act, Assert
    expect(await read()).toEqual({ pending: [] });
  });

  it("gives a web build skipped for an install, with its reason and since when", async () => {
    // Arrange
    ctx.seed.buildState(JSON.stringify({ api: "822244f", web: "4f83ee3", pending: { web: { reason: "install", since: "2026-11-17T10:10:17.077Z", commit: "6325398" } } }));

    // Act, Assert
    expect(await read()).toEqual({ pending: [{ target: "web", reason: "install", since: "2026-11-17T10:10:17.077Z" }] });
  });

  it("gives a failed target, in the order api, web, desktop", async () => {
    // Arrange
    ctx.seed.buildState(
      JSON.stringify({
        pending: {
          desktop: { reason: "install", since: "2026-11-17T09:00:00.000Z", commit: "aaa" },
          api: { reason: "failed", since: "2026-11-17T11:00:00.000Z", commit: "bbb" },
        },
      }),
    );

    // Act, Assert
    expect(await read()).toEqual({
      pending: [
        { target: "api", reason: "failed", since: "2026-11-17T11:00:00.000Z" },
        { target: "desktop", reason: "install", since: "2026-11-17T09:00:00.000Z" },
      ],
    });
  });

  it("skips an entry it cannot read and keeps the others", async () => {
    // Arrange
    ctx.seed.buildState(JSON.stringify({ pending: { api: { reason: "broken" }, web: { reason: "failed", since: "2026-11-17T11:00:00.000Z" }, other: { reason: "failed", since: "2026-11-17T11:00:00.000Z" } } }));

    // Act, Assert
    expect(await read()).toEqual({ pending: [{ target: "web", reason: "failed", since: "2026-11-17T11:00:00.000Z" }] });
  });

  it("has nothing pending when the file is not valid JSON", async () => {
    // Arrange: a file caught half-written.
    ctx.seed.buildState('{ "pending": { "web": {');

    // Act, Assert
    expect(await read()).toEqual({ pending: [] });
  });
});
