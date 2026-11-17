import { ConflictError, ValidationError } from "../../shared/errors.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { AUDIO_EXTENSIONS, type Transcription } from "./dictation.schema.js";
import type { Transcriber } from "./dictation.transcriber.js";

export interface DictationService {
  // `type` as the Content-Type header gives it, its parameters (`;codecs=opus`) included.
  transcribe(audio: Buffer, type: string | undefined): Promise<Transcription>;
}

export function createDictationService({ appSettings, transcriber }: { appSettings: Pick<AppSettingsRepository, "openaiKey">; transcriber: Transcriber }): DictationService {
  return {
    transcribe: async (audio, type) => {
      const baseType = (type ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      const extension = AUDIO_EXTENSIONS[baseType];
      if (extension === undefined) throw new ValidationError({ body: ["The audio must be webm, mp4 or ogg"] });
      if (audio.length === 0) throw new ValidationError({ body: ["The audio is empty"] });
      const key = await appSettings.openaiKey();
      if (key === null) throw new ConflictError("dictation_not_configured", "No OpenAI key saved in « Réglages »");
      return { text: await transcriber.transcribe({ audio, type: baseType, extension, key }) };
    },
  };
}
