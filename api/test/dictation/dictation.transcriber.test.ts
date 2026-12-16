import type { ExecFileException } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createWhisperTranscriber, TIMEOUT_MS, type ExecFile } from "../../src/features/dictation/dictation.transcriber.js";
import { AppError } from "../../src/shared/errors.js";

const os = vi.hoisted(() => ({ cores: 16 }));
vi.mock("node:os", async (importOriginal) => ({ ...(await importOriginal<typeof import("node:os")>()), availableParallelism: () => os.cores }));

// app FR-19, FR-20, `settings` BR-07: whisper.cpp's run and its failures mapped to the API's, on a fake execFile: never whisper.cpp itself.

describe("whisper.cpp transcriber", () => {
  beforeEach(() => {
    os.cores = 16;
  });
  const input = { audio: Buffer.from("fake wav"), program: "C:\\whisper\\whisper-cli.exe", model: "C:\\models\\ggml-custom.bin" };
  // The fake answers as execFile's callback would, and keeps what the WAV file held while it ran.
  const execAnswering = (error: Partial<ExecFileException> | null, stdout = "", stderr = "") => {
    const seen: { wav: string; content: string }[] = [];
    const fake = vi.fn<ExecFile>((_file, args, _options, callback) => {
      const wav = args[args.indexOf("-f") + 1] ?? "";
      seen.push({ wav, content: readFileSync(wav, "utf8") });
      callback(error === null ? null : Object.assign(new Error("failed"), error), stdout, stderr);
    });
    return { fake, seen };
  };
  const errorOf = async (promise: Promise<unknown>) => {
    const error = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };

  it("runs the program with the model on the WAV on half the CPU threads, hidden, and answers stdout trimmed, the WAV removed", async () => {
    // Arrange
    const { fake, seen } = execAnswering(null, "\n Bonjour tout le monde. \n");

    // Act
    const text = await createWhisperTranscriber({ execFile: fake }).transcribe(input);

    // Assert
    expect(text).toBe("Bonjour tout le monde.");
    const [file, args, options] = fake.mock.calls[0] ?? [];
    expect(file).toBe(input.program);
    expect(args).toEqual(["-m", input.model, "-f", seen[0]?.wav, "-l", "auto", "-nt", "-np", "-t", "8"]);
    expect(options).toMatchObject({ timeout: TIMEOUT_MS, windowsHide: true });
    expect(seen[0]?.content).toBe("fake wav");
    expect(existsSync(seen[0]?.wav ?? "")).toBe(false);
  });

  it("runs on one thread on a machine with a single logical core", async () => {
    // Arrange
    os.cores = 1;
    const { fake } = execAnswering(null, "Bonjour.");

    // Act
    await createWhisperTranscriber({ execFile: fake }).transcribe(input);

    // Assert
    const args = fake.mock.calls[0]?.[1] ?? [];
    expect(args[args.indexOf("-t") + 1]).toBe("1");
  });

  it("returns 502 dictation_failed on a non-zero exit, stderr in no message, the WAV removed", async () => {
    // Arrange
    const { fake, seen } = execAnswering({ code: 1 }, "", "error: secret detail");

    // Act
    const error = await errorOf(createWhisperTranscriber({ execFile: fake }).transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 502, code: "dictation_failed" });
    expect(error.message).not.toContain("secret detail");
    expect(existsSync(seen[0]?.wav ?? "")).toBe(false);
  });

  it("returns 504 dictation_timeout when the run is killed at its timeout", async () => {
    // Arrange
    const { fake } = execAnswering({ killed: true, signal: "SIGTERM" });

    // Act
    const error = await errorOf(createWhisperTranscriber({ execFile: fake }).transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 504, code: "dictation_timeout" });
  });

  it("returns 502 dictation_failed when the output goes past its buffer", async () => {
    // Arrange
    const { fake } = execAnswering({ killed: true, code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" } as Partial<ExecFileException>);

    // Act
    const error = await errorOf(createWhisperTranscriber({ execFile: fake }).transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 502, code: "dictation_failed" });
  });

  it("returns 409 dictation_whisper_missing when the program cannot be found", async () => {
    // Arrange
    const { fake } = execAnswering({ code: "ENOENT" });

    // Act
    const error = await errorOf(createWhisperTranscriber({ execFile: fake }).transcribe(input));

    // Assert
    expect(error).toMatchObject({ status: 409, code: "dictation_whisper_missing" });
  });
});
