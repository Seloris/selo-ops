import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_AUDIO_BYTES, transcriptionSchema } from "../../src/features/dictation/dictation.schema.js";
import type { ProblemDetails } from "../../src/shared/errors.js";
import { createTestContext, FAKE_TRANSCRIPTION } from "../setup.js";

// app FR-19, FR-20, `settings` BR-07: a dictation's audio transcribed with the program and the model of « Dictée » (a fake transcriber here, never whisper.cpp).

describe("POST /v1/transcribe", () => {
  let ctx: Awaited<ReturnType<typeof createTestContext>>;
  const dir = mkdtempSync(join(tmpdir(), "selo-dictation-"));
  const program = join(dir, "whisper-cli.exe");
  const model = join(dir, "ggml-custom.bin");

  beforeAll(async () => {
    ctx = await createTestContext();
  });

  beforeEach(async () => {
    await ctx.reset();
    writeFileSync(program, "");
    writeFileSync(model, "");
  });

  const AUDIO = Buffer.from("fake wav bytes");
  const savePaths = () => request(ctx.app).patch("/v1/settings").send({ seloOps: { whisperProgram: program, whisperModel: model } }).expect(200);
  const transcribe = (type: string, body: Buffer) => request(ctx.app).post("/v1/transcribe").set("Content-Type", type).send(body);

  it("answers the transcriber's text for a WAV, run with the saved program and model", async () => {
    // Arrange
    await savePaths();

    // Act
    const res = await transcribe("audio/wav", AUDIO);

    // Assert
    expect(res.status).toBe(200);
    expect(transcriptionSchema.parse(res.body)).toEqual({ text: FAKE_TRANSCRIPTION });
    expect(ctx.transcriptions).toEqual([{ program, model, size: AUDIO.length }]);
  });

  it("returns 409 dictation_not_configured while the program or the model is not saved", async () => {
    // Arrange
    await request(ctx.app).patch("/v1/settings").send({ seloOps: { whisperProgram: program } }).expect(200);

    // Act
    const res = await transcribe("audio/wav", AUDIO);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("dictation_not_configured");
    expect(ctx.transcriptions).toEqual([]);
  });

  it("returns 409 dictation_whisper_missing when a saved path is gone", async () => {
    // Arrange
    await savePaths();
    rmSync(model);

    // Act
    const res = await transcribe("audio/wav", AUDIO);

    // Assert
    expect(res.status).toBe(409);
    expect((res.body as ProblemDetails).code).toBe("dictation_whisper_missing");
    expect(ctx.transcriptions).toEqual([]);
  });

  it.each([
    ["another type", "audio/webm", AUDIO],
    ["a JSON body", "application/json", Buffer.from('{"a":1}')],
    ["an empty body", "audio/wav", Buffer.alloc(0)],
  ])("returns 400 for %s", async (_case, type, body) => {
    // Arrange
    await savePaths();

    // Act
    const res = await transcribe(type, body);

    // Assert
    expect(res.status).toBe(400);
    expect(ctx.transcriptions).toEqual([]);
  });

  it("returns 413 over 25 MB", async () => {
    // Arrange
    await savePaths();

    // Act
    const res = await transcribe("audio/wav", Buffer.alloc(MAX_AUDIO_BYTES + 1));

    // Assert
    expect(res.status).toBe(413);
    expect(ctx.transcriptions).toEqual([]);
  });
});
