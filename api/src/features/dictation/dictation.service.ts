import { ConflictError, ValidationError } from "../../shared/errors.js";
import { isFile } from "../../shared/files.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { AUDIO_TYPE, type Transcription } from "./dictation.schema.js";
import { WhisperMissingError, type Transcriber } from "./dictation.transcriber.js";

export interface DictationService {
  // `type` as the Content-Type header gives it, its parameters included.
  transcribe(audio: Buffer, type: string | undefined): Promise<Transcription>;
}

export function createDictationService({ appSettings, transcriber }: { appSettings: Pick<AppSettingsRepository, "whisperPaths">; transcriber: Transcriber }): DictationService {
  return {
    transcribe: async (audio, type) => {
      const baseType = (type ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
      if (baseType !== AUDIO_TYPE) throw new ValidationError({ body: ["The audio must be WAV"] });
      if (audio.length === 0) throw new ValidationError({ body: ["The audio is empty"] });
      const { whisperProgram: program, whisperModel: model } = await appSettings.whisperPaths();
      if (program === null || model === null) throw new ConflictError("dictation_not_configured", "The Whisper program or model is not set in « Réglages »");
      if (!isFile(program) || !isFile(model)) throw new WhisperMissingError();
      return { text: await transcriber.transcribe({ audio, program, model }) };
    },
  };
}
