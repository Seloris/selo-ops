import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_AUDIO_BYTES, transcriptionSchema } from "../../src/features/dictation/dictation.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createTestContext, FAKE_TRANSCRIPTION } from "../setup.js";

// app FR-19, FR-20, `settings` BR-07: a dictation's audio transcribed with the key of « Dictée » (a fake transcriber here, never OpenAI).

describe("POST /v1/transcribe", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
  });

  const AUDIO = Buffer.from("fake audio bytes");
  const saveKey = () => request(ctx.app).patch("/v1/settings").send({ seloOps: { openaiKey: "sk-test-key" } });
  const transcribe = (type: string, body: Buffer) => request(ctx.app).post("/v1/transcribe").set("Content-Type", type).send(body);

  it.each([
    ["audio/webm;codecs=opus", "webm"],
    ["audio/mp4", "mp4"],
    ["audio/ogg; codecs=opus", "ogg"],
  ])("answers the transcriber's text for %s, the file named .%s, with the saved key", async (type, extension) => {
    // Arrange
    await saveKey();

    // Act
    const res = await transcribe(type, AUDIO);

    // Assert
    expect(res.status).toBe(200);
    expect(transcriptionSchema.parse(res.body)).toEqual({ text: FAKE_TRANSCRIPTION });
    expect(ctx.transcriptions).toEqual([{ extension, key: "sk-test-key", size: AUDIO.length }]);
  });

  it("returns 409 while no key is saved", async () => {
    // Act
    const res = await transcribe("audio/webm", AUDIO);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("dictation_not_configured");
    expect(ctx.transcriptions).toEqual([]);
  });

  it.each([
    ["another type", "audio/wav", AUDIO],
    ["a JSON body", "application/json", Buffer.from('{"a":1}')],
    ["an empty body", "audio/webm", Buffer.alloc(0)],
  ])("returns 400 for %s", async (_case, type, body) => {
    // Arrange
    await saveKey();

    // Act
    const res = await transcribe(type, body);

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.transcriptions).toEqual([]);
  });

  it("returns 413 over 25 MB", async () => {
    // Arrange
    await saveKey();

    // Act
    const res = await transcribe("audio/webm", Buffer.alloc(MAX_AUDIO_BYTES + 1));

    // Assert
    expect(res.status).toBe(413);
    expect(ctx.transcriptions).toEqual([]);
  });
});
