import { z } from "zod";
import { problemDetailsSchema } from "../../shared/errors.js";
import { registry } from "../../shared/openapi.js";

// OpenAI's upload limit.
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
// The recorder's types (webm on Chrome, mp4 on Safari, ogg on Firefox) and the extension OpenAI reads the format from.
export const AUDIO_EXTENSIONS: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" };

export const transcriptionSchema = z.object({ text: z.string() }).meta({ id: "Transcription" });
export type Transcription = z.infer<typeof transcriptionSchema>;

const problem = (description: string) => ({
  description,
  content: { "application/problem+json": { schema: problemDetailsSchema } },
});
const audio = { schema: z.string().meta({ format: "binary" }) };

registry.registerPath({
  method: "post",
  path: "/v1/transcribe",
  summary: "Transcribe a dictation's audio through OpenAI, with the key of « Dictée »; nothing kept",
  request: { body: { content: Object.fromEntries(Object.keys(AUDIO_EXTENSIONS).map((type) => [type, audio])) } },
  responses: {
    200: { description: "The text heard", content: { "application/json": { schema: transcriptionSchema } } },
    400: problem("An empty body, or a type other than webm, mp4 or ogg audio"),
    409: problem("No OpenAI key saved (dictation_not_configured)"),
    413: problem("Audio over 25 MB"),
    502: problem("OpenAI refused the key (dictation_key_rejected) or failed (dictation_failed)"),
    504: problem("OpenAI did not answer within 60 s"),
  },
});
