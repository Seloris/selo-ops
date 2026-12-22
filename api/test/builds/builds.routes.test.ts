import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { appChangelogSchema, pendingBuildsSchema } from "../../src/features/builds/builds.schema.js";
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

  it("gives a failed target's last failure: when, its exit code and its last lines", async () => {
    // Arrange
    const failure = { at: "2026-11-21T12:19:47.483Z", exitCode: 2, lines: ["src/a.ts(1,1): error TS2322: bad"] };
    ctx.seed.buildState(JSON.stringify({ pending: { web: { reason: "failed", since: "2026-11-21T12:11:06.790Z", commit: "fbaabd2", failure } } }));

    // Act, Assert
    expect(await read()).toEqual({ pending: [{ target: "web", reason: "failed", since: "2026-11-21T12:11:06.790Z", failure }] });
  });

  it("keeps a failed target whose failure it cannot read, without its failure", async () => {
    // Arrange
    ctx.seed.buildState(JSON.stringify({ pending: { web: { reason: "failed", since: "2026-11-21T12:11:06.790Z", failure: { at: "nope", exitCode: "x" } } } }));

    // Act, Assert
    expect(await read()).toEqual({ pending: [{ target: "web", reason: "failed", since: "2026-11-21T12:11:06.790Z" }] });
  });

  // `project` BR-43: the plugins' versions decide, so a failure may come with an exit code 0, or none.
  it.each([0, 1, null])("gives the selo plugins' failed update after the builds, exit code %s", async (exitCode) => {
    // Arrange
    const failure = { at: "2026-12-22T09:00:00.000Z", exitCode, lines: ["selo-flow: 3.23.0 still installed, 3.24.0 developed"] };
    ctx.seed.buildState(
      JSON.stringify({
        pending: {
          plugins: { reason: "failed", since: "2026-12-22T09:00:00.000Z", commit: "aaa", failure },
          desktop: { reason: "install", since: "2026-12-22T08:00:00.000Z", commit: "aaa" },
        },
      }),
    );

    // Act, Assert
    expect(await read()).toEqual({
      pending: [
        { target: "desktop", reason: "install", since: "2026-12-22T08:00:00.000Z" },
        { target: "plugins", reason: "failed", since: "2026-12-22T09:00:00.000Z", failure },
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

// `app` FR-28: the app's own changelog, read on each request, for the update panel.
describe("GET /v1/builds/changelog", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  it("gives the changelog's text as written", async () => {
    // Arrange
    const text = "# Changelog\n\n## 0.61 — 2026-11-20\n\n- Ajouté — Un badge.\n";
    ctx.seed.appChangelog(text);

    // Act
    const res = await request(ctx.app).get("/v1/builds/changelog").expect(200);

    // Assert
    expect(appChangelogSchema.parse(res.body)).toEqual({ text });
  });

  it("gives an empty text when the file is absent", async () => {
    // Act
    const res = await request(ctx.app).get("/v1/builds/changelog").expect(200);

    // Assert
    expect(res.body).toEqual({ text: "" });
  });
});

// `app` FR-29: the API restarted through the desktop app's program, never the real one here.
describe("POST /v1/builds/restart", () => {
  describe("with the desktop app's program", () => {
    let ctx: Awaited<ReturnType<typeof createTestContext>>;

    beforeAll(async () => {
      ctx = await createTestContext();
    });

    beforeEach(async () => {
      await ctx.reset();
    });

    it("asks the desktop app to restart the API and answers at once", async () => {
      // Act
      await request(ctx.app).post("/v1/builds/restart").expect(202);

      // Assert
      expect(ctx.restarts()).toBe(1);
    });

    it("answers 502 when the program cannot be started", async () => {
      // Arrange
      ctx.answerRestart(new Error("spawn selo-ops.exe ENOENT"));

      // Act
      const res = await request(ctx.app).post("/v1/builds/restart").expect(502);

      // Assert
      expect(res.body.code).toBe("api_restart_failed");
    });
  });

  describe("without it (the dev servers, the demo)", () => {
    let ctx: Awaited<ReturnType<typeof createTestContext>>;

    beforeAll(async () => {
      ctx = await createTestContext({ withoutRestarter: true });
    });

    it("refuses with 409, restarting nothing", async () => {
      // Act
      const res = await request(ctx.app).post("/v1/builds/restart").expect(409);

      // Assert
      expect(res.body.code).toBe("api_restart_unavailable");
      expect(ctx.restarts()).toBe(0);
    });
  });
});
