import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sessionNames } from "../../src/features/sessions/sessions.table.js";
import { sessionsListSchema, type SessionRow as Session } from "../../src/features/sessions/sessions.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRun, buildSessionFile } from "../factories.js";
import { createTestContext } from "../setup.js";

describe("session name routes", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const only = async (): Promise<Session> => {
    const res = await request(ctx.app).get("/v1/sessions");
    const { sessions } = sessionsListSchema.parse(res.body);
    expect(sessions).toHaveLength(1);
    return sessions[0]!;
  };
  const putName = (id: string, body: unknown) => request(ctx.app).put(`/v1/sessions/${id}/name`).send(body as object);

  it("gives no name to a session that has none", async () => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));

    // Act
    const session = await only();

    // Assert
    expect(session.name).toBeNull();
  });

  it("saves a name, trimmed, and gives it on the session", async () => {
    // Arrange
    ctx.clock.set("2026-03-01T08:00:00.000Z");
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));

    // Act
    const res = await putName("s1", { text: "  Refonte du header  " });

    // Assert
    expect(res.status).toBe(204);
    expect(await ctx.db.select().from(sessionNames)).toEqual([
      { sessionId: "s1", name: "Refonte du header", updatedAt: new Date("2026-03-01T08:00:00.000Z") },
    ]);
    expect((await only()).name).toBe("Refonte du header");
  });

  it("replaces the name of a session", async () => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));
    await putName("s1", { text: "first" }).expect(204);

    // Act
    await putName("s1", { text: "second" }).expect(204);

    // Assert
    expect(await ctx.db.select().from(sessionNames)).toHaveLength(1);
    expect((await only()).name).toBe("second");
  });

  it.each([[""], ["   "]])("clears the name when the text is %j", async (text) => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));
    await putName("s1", { text: "a name" }).expect(204);

    // Act
    const res = await putName("s1", { text });

    // Assert
    expect(res.status).toBe(204);
    expect(await ctx.db.select().from(sessionNames)).toEqual([]);
    expect((await only()).name).toBeNull();
  });

  it("keeps the name when a new run of the session starts", async () => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ id: "s1:1", phase: "job-done" }) }));
    await putName("s1", { text: "Header" }).expect(204);
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ id: "s1:2", phase: "working" }) }));

    // Act
    const session = await only();

    // Assert
    expect(session.name).toBe("Header");
  });

  it("accepts 80 characters and refuses 81", async () => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));

    // Act
    const ok = await putName("s1", { text: "a".repeat(80) });
    const tooLong = await putName("s1", { text: "b".repeat(81) });

    // Assert
    expect(ok.status).toBe(204);
    expect(tooLong.status).toBe(400);
    expect((await only()).name).toBe("a".repeat(80));
  });

  it("returns 400 when the body has no text", async () => {
    // Arrange
    ctx.seed.session(buildSessionFile({ sessionId: "s1", current: buildRun({ phase: "working" }) }));

    // Act
    const res = await putName("s1", {});

    // Assert
    expect(res.status).toBe(400);
  });

  it("returns 404 when the session is not in the export", async () => {
    // Act
    const res = await putName("missing", { text: "x" });

    // Assert
    expect(res.status).toBe(404);
    expect((res.body as ProblemDetails).code).toBe("not_found");
    expect(await ctx.db.select().from(sessionNames)).toEqual([]);
  });
});
