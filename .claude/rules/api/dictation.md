---
description: "api — dictation. Use when changing the files it covers."
paths:
  - "api/src/features/dictation/**"
  - "api/test/dictation/**"
---

# api — dictation

- Dictation (`app` FR-19, `settings` BR-07, `src/features/dictation/`): `POST /v1/transcribe` takes the browser's 16 kHz mono WAV as the raw body (`audio/wav` only, 25 MB at most) and runs whisper.cpp's `whisper-cli` on it, the program and the ggml model of « Dictée » kept in `app_settings` (`whisperProgram`, `whisperModel`: full paths checked as existing files when saved and before each run), through `execFile` (no shell, hidden window, `-m {model} -f {wav} -l auto -nt -np -t {half of os.availableParallelism(), at least 1}`, 5 min; a CUDA or Vulkan build of whisper.cpp is used just by pointing « Programme whisper.cpp » at its `whisper-cli`; the model is loaded per run, about 0.4 s for large-v3-turbo on a GPU, so none is kept resident), the WAV a temporary file removed after the run; stdout trimmed is the text, stderr never in an answer; nothing of the audio is kept. Tests use a fake transcriber, and a fake `execFile` for the real one; the demo a fake transcriber and two empty files seeded as the paths: never whisper.cpp.
