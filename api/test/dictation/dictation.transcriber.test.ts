import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenAiTranscriber, TRANSCRIBE_MODEL } from "../../src/features/dictation/dictation.transcriber.js";
import { AppError } from "../../src/shared/errors.js";

// app FR-20, `settings` BR-07: OpenAI's answers mapped to the API's, on a fake fetch: never OpenAI itself.

describe("OpenAI transcriber", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const input = { audio: Buffer.from("fake audio"), type: "audio/webm", extension: "webm", key: "sk-secret-key" };
  const fetchAnswering = (answer: () => Promise<Response>) => {
    const fake = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() => answer());
    vi.stubGlobal("fetch", fake);
    return fake;
  };
  const errorOf = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };

  it("sends the audio as a named file with the model and the key, and answers the text", async () => {
    // Arrange
    const fake = fetchAnswering(() => Promise.resolve(Response.json({ text: "bonjour" })));

    // Act
    const text = await createOpenAiTranscriber().transcribe(input);

    // Assert
    expect(text).toBe("bonjour");
    const [url, init] = fake.mock.calls[0] ?? [];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(init?.headers).toEqual({ Authorization: "Bearer sk-secret-key" });
    const form = init?.body as FormData;
    expect(form.get("model")).toBe(TRANSCRIBE_MODEL);
    const file = form.get("file") as File;
    expect(file.name).toBe("dictation.webm");
    expect(file.type).toBe("audio/webm");
    expect(file.size).toBe(input.audio.length);
  });

  it("returns 502 dictation_key_rejected when OpenAI refuses the key, the key in no message", async () => {
    // Arrange
    fetchAnswering(() => Promise.resolve(Response.json({ error: { message: "Incorrect API key provided: sk-secret-key" } }, { status: 401 })));

    // Act
    const error = await errorOf(createOpenAiTranscriber().transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 502, code: "dictation_key_rejected" });
    expect(error.message).not.toContain("sk-secret-key");
  });

  it("returns 502 with OpenAI's status for any other failure", async () => {
    // Arrange
    fetchAnswering(() => Promise.resolve(new Response("oops", { status: 500 })));

    // Act
    const error = await errorOf(createOpenAiTranscriber().transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 502, code: "dictation_failed" });
    expect(error.message).toContain("500");
  });

  it("returns 502 when OpenAI cannot be reached", async () => {
    // Arrange
    fetchAnswering(() => Promise.reject(new TypeError("fetch failed")));

    // Act
    const error = await errorOf(createOpenAiTranscriber().transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 502, code: "dictation_failed" });
  });

  it("returns 504 when OpenAI does not answer in time", async () => {
    // Arrange
    fetchAnswering(() => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError")));

    // Act
    const error = await errorOf(createOpenAiTranscriber().transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 504, code: "dictation_timeout" });
  });
});
