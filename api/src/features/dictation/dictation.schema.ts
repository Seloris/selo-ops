import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// 10 minutes of 16 kHz mono 16-bit WAV is about 19.2 MB.
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
// The browser turns the recording into what whisper.cpp reads without ffmpeg.
export const AUDIO_TYPE = "audio/wav";

export const transcriptionSchema = z.object({ text: z.string() }).meta({ id: "Transcription" });
export type Transcription = z.infer<typeof transcriptionSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});

registry.registerPath({
  method: "post",
  path: "/v1/transcribe",
  summary: "Transcribe a dictation's audio on this machine, with the program and the model of « Dictée »; nothing kept",
  request: { body: { content: { [AUDIO_TYPE]: { schema: z.string().meta({ format: "binary" }) } } } },
  responses: {
    200: { description: "The text heard", content: { "application/json": { schema: transcriptionSchema } } },
    400: problem("An empty body, or a type other than audio/wav"),
    409: problem("The program or the model is not saved (dictation_not_configured), or a saved one is gone (dictation_whisper_missing)"),
    413: problem("Audio over 25 MB"),
    502: problem("whisper.cpp failed (dictation_failed)"),
    504: problem("whisper.cpp did not end within 5 minutes (dictation_timeout)"),
  },
});
