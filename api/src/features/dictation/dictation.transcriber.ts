import { z } from "zod";
import { AppError } from "../../shared/errors.js";

export interface TranscribeInput {
  audio: Buffer;
  type: string;
  extension: string;
  key: string;
}

// Turns a dictation's audio into text (app FR-19): OpenAI in the server, a fake in the tests and the demo.
export interface Transcriber {
  transcribe(input: TranscribeInput): Promise<string>;
}

export const TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe";
const URL = "https://api.openai.com/v1/audio/transcriptions";
const TIMEOUT_MS = 60_000;
const answerSchema = z.object({ text: z.string() });

// `settings` BR-07: the key and the audio go to OpenAI only, never into a message or a log (OpenAI's own error echoes the key).
export function createOpenAiTranscriber(): Transcriber {
  return {
    transcribe: async ({ audio, type, extension, key }) => {
      const form = new FormData();
      form.append("model", TRANSCRIBE_MODEL);
      form.append("file", new Blob([new Uint8Array(audio)], { type }), `dictation.${extension}`);
      try {
        const res = await fetch(URL, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status === 401) throw new AppError(502, "dictation_key_rejected", "OpenAI refused the key");
        if (!res.ok) throw new AppError(502, "dictation_failed", `OpenAI answered ${String(res.status)}`);
        const answer = answerSchema.safeParse(await res.json());
        if (!answer.success) throw new AppError(502, "dictation_failed", "OpenAI's answer holds no text");
        return answer.data.text;
      } catch (error) {
        if (error instanceof AppError) throw error;
        if (error instanceof Error && error.name === "TimeoutError") throw new AppError(504, "dictation_timeout", "OpenAI did not answer in time");
        throw new AppError(502, "dictation_failed", "OpenAI could not be reached");
      }
    },
  };
}
