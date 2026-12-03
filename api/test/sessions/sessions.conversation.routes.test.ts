import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { conversationSchema } from "../../src/features/sessions/sessions.schema.js";
import { createSessionLinkRepository } from "../../src/features/sessions/sessions.repository.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { buildRunningStatusFile, buildSessionFile, transcriptFolderOf } from "../factories.js";
import { createTestContext } from "../setup.js";

// `session` BR-27, sessions-live FR-67: GET /v1/sessions/:id/conversation reads the transcript of a session the server
// knows, never a path the caller names.

const prompt = (text: string) => ({ type: "user", timestamp: "2026-01-01T09:00:00.000Z", message: { role: "user", content: text } });
const textsOf = (body: unknown) => conversationSchema.parse(body).messages.map((m) => m.parts.map((p) => ("text" in p ? p.text : p.kind)).join(""));

describe("sessions routes — conversation", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const get = (id: string, query: Record<string, string | string[]> = {}) => request(ctx.app).get(`/v1/sessions/${id}/conversation`).query(query);

  // An export session whose file names its transcript.
  const exported = (lines: unknown[]) => {
    const file = buildSessionFile();
    const transcriptPath = ctx.seed.transcript("named-folder", file.sessionId, lines);
    ctx.seed.session({ ...file, transcriptPath });
    return file;
  };

  it("returns 404 when the session is neither in the export nor running outside selo", async () => {
    // Act
    const res = await get("00000000-0000-4000-8000-999999999999");

    // Assert
    expect(res.status).toBe(404);
  });

  it("reads an export session's transcript through the path its file names", async () => {
    // Arrange
    const file = exported([prompt("Fix the build")]);

    // Act
    const res = await get(file.sessionId);

    // Assert
    expect(res.status).toBe(200);
    expect(conversationSchema.parse(res.body)).toMatchObject({ isAvailable: true, before: null });
    expect(textsOf(res.body)).toEqual(["Fix the build"]);
  });

  it("finds an export session's transcript under its folder when its file names none", async () => {
    // Arrange
    const file = buildSessionFile({ transcriptPath: null });
    ctx.seed.session(file);
    ctx.seed.transcript(file.rootKey, file.sessionId, [prompt("Found by its id")]);

    // Act
    const res = await get(file.sessionId);

    // Assert
    expect(res.status).toBe(200);
    expect(textsOf(res.body)).toEqual(["Found by its id"]);
  });

  it("reads the transcript a running session outside selo writes", async () => {
    // Arrange
    const cwd = ctx.code.folder("scratch");
    const status = buildRunningStatusFile({ cwd });
    ctx.seed.running(status);
    ctx.seed.transcript(transcriptFolderOf(cwd), status.sessionId, [prompt("Outside selo")]);

    // Act
    const res = await get(status.sessionId);

    // Assert
    expect(res.status).toBe(200);
    expect(textsOf(res.body)).toEqual(["Outside selo"]);
  });

  describe("another session's message (sessions-live FR-162)", () => {
    const DESKTOP_ID = "local_5b7d2c1e-8f3a-4e6b-9c0d-1a2b3c4d5e6f";
    const peer = (from: string) => ({ ...prompt("<cross-session-message>Prêt</cross-session-message>"), isMeta: true, origin: { kind: "peer", from, name: "factures", body: "Prêt" } });
    const linked = async (...sessionIds: string[]) =>
      createSessionLinkRepository(ctx.db).saveMany(sessionIds.map((sessionId) => ({ sessionId, origin: "app" as const, jobId: null, bridgeSessionId: null, desktopSessionId: DESKTOP_ID })));
    const senderOf = async (id: string) => conversationSchema.parse((await get(id)).body).messages[0]?.received?.sessionId;

    it("names the session Selo Ops knows behind the desktop app's id, or Claude Code's", async () => {
      // Arrange
      const sender = buildSessionFile();
      ctx.seed.session(sender);
      await linked(sender.sessionId);

      // Act and assert
      expect(await senderOf(exported([peer(DESKTOP_ID)]).sessionId)).toBe(sender.sessionId);
      expect(await senderOf(exported([peer(sender.sessionId)]).sessionId)).toBe(sender.sessionId);
    });

    it("names none for an id no known session has, or that several share", async () => {
      // Arrange
      const senders = [buildSessionFile(), buildSessionFile()];
      for (const s of senders) ctx.seed.session(s);
      const file = exported([peer(DESKTOP_ID)]);

      // Act and assert
      expect(await senderOf(file.sessionId)).toBeNull();
      await linked(...senders.map((s) => s.sessionId));
      expect(await senderOf(file.sessionId)).toBeNull();
    });
  });

  it("answers unavailable when the session's transcript is missing", async () => {
    // Arrange
    const file = buildSessionFile({ transcriptPath: null });
    ctx.seed.session(file);

    // Act
    const res = await get(file.sessionId, { before: "0" });

    // Assert
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isAvailable: false, messages: [], before: null });
  });

  it("ignores a path the caller names", async () => {
    // Arrange
    const file = exported([prompt("Its own")]);
    const other = ctx.seed.transcript("other-folder", "someone-else", [prompt("Someone else's")]);

    // Act
    const res = await get(file.sessionId, { path: other });

    // Assert
    expect(res.status).toBe(200);
    expect(textsOf(res.body)).toEqual(["Its own"]);
  });

  it("gives every message from an offset", async () => {
    // Arrange
    const first = JSON.stringify(prompt("One"));
    const file = exported([prompt("One"), prompt("Two")]);

    // Act
    const res = await get(file.sessionId, { from: String(Buffer.byteLength(first) + 1) });

    // Assert
    expect(res.status).toBe(200);
    expect(textsOf(res.body)).toEqual(["Two"]);
  });

  it.each([
    ["not a number", { before: "abc" }],
    ["negative", { before: "-1" }],
    ["an exponent", { from: "1e3" }],
    ["given twice", { from: ["0", "0"] }],
    ["both offsets", { before: "0", from: "0" }],
    ["not at a line start", { before: "3" }],
    ["past the end", { from: "100000" }],
  ])("returns 400 when the offset is %s", async (_, query) => {
    // Arrange
    const file = exported([prompt("One"), prompt("Two")]);

    // Act
    const res = await get(file.sessionId, query);

    // Assert
    expect(res.status).toBe(400);
    expect((res.body as ProblemDetails).code).toBe("validation_failed");
  });
});
