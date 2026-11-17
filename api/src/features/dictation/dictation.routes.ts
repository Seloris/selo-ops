import express, { Router } from "express";
import { MAX_AUDIO_BYTES } from "./dictation.schema.js";
import type { DictationService } from "./dictation.service.js";

// Every type read as raw bytes: the service says which ones it takes.
const rawAudio = express.raw({ type: () => true, limit: MAX_AUDIO_BYTES });

// Public, like the whole application (see app.ts); `app` FR-14 keeps foreign pages off this route, which runs a program.
export function dictationRoutes({ dictation }: { dictation: DictationService }): Router {
  const router = Router();
  router.post("/v1/transcribe", rawAudio, async (req, res) => {
    // A body another parser took (JSON) or none at all is no audio.
    const audio = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    res.json(await dictation.transcribe(audio, req.get("content-type")));
  });
  return router;
}
