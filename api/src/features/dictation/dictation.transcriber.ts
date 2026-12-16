import { execFile as nodeExecFile, type ExecFileException } from "node:child_process";
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { AppError, ConflictError } from "../../shared/errors.js";

export interface TranscribeInput {
  // 16 kHz mono WAV.
  audio: Buffer;
  program: string;
  model: string;
}

// Turns a dictation's audio into text (app FR-19): whisper.cpp in the server, a fake in the tests and the demo.
export interface Transcriber {
  transcribe(input: TranscribeInput): Promise<string>;
}

export class WhisperMissingError extends ConflictError {
  constructor() {
    super("dictation_whisper_missing", "The Whisper program or model saved in « Réglages » is gone");
  }
}

export type ExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; windowsHide: boolean; maxBuffer: number; encoding: "utf8" },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void,
) => unknown;

// A first model load plus 10 minutes of audio on a CPU build.
export const TIMEOUT_MS = 5 * 60 * 1000;
const MAX_BUFFER = 1024 * 1024;

// `settings` BR-07: the audio never leaves this machine; whisper.cpp's stderr never reaches an answer.
export function createWhisperTranscriber({ execFile = nodeExecFile as ExecFile }: { execFile?: ExecFile } = {}): Transcriber {
  return {
    transcribe: async ({ audio, program, model }) => {
      const wav = join(tmpdir(), `selo-dictation-${randomUUID()}.wav`);
      try {
        await writeFile(wav, audio);
        // `-l auto`: the language heard (whisper.cpp defaults to English); `-nt -np`: the text alone on stdout;
        // `-t`: half the logical cores: a GPU build runs as fast on 4 threads as on 16, a CPU build is
        // about 25 % slower than on every core but leaves the machine usable while it transcribes.
        const args = ["-m", model, "-f", wav, "-l", "auto", "-nt", "-np", "-t", String(Math.max(1, Math.floor(availableParallelism() / 2)))];
        return await new Promise<string>((resolve, reject) => {
          execFile(program, args, { timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_BUFFER, encoding: "utf8" }, (error, stdout) => {
            if (error === null) return resolve(stdout.trim());
            if (error.code === "ENOENT") return reject(new WhisperMissingError());
            // `killed` is also set past maxBuffer: only the timeout is a 504.
            if (error.killed && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return reject(new AppError(504, "dictation_timeout", "whisper.cpp did not end in time"));
            reject(new AppError(502, "dictation_failed", `whisper.cpp failed (exit ${String(error.code ?? error.signal)})`));
          });
        });
      } finally {
        await rm(wav, { force: true });
      }
    },
  };
}
