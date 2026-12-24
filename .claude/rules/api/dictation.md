---
description: "api — dictation. Use when changing the files it covers."
paths:
  - "api/src/features/dictation/**"
  - "api/test/dictation/**"
---

# api — dictation

- `POST /v1/transcribe` (`app` FR-19, `settings` BR-07): the browser's 16 kHz mono WAV as the raw body (`audio/wav` only, 25 MB at most), given to whisper.cpp's `whisper-cli` through `execFile` (no shell, 5 min), from a temporary file removed after the run. Nothing of the audio is kept; stderr is never in an answer.
- « Programme whisper.cpp » and the model are full paths, checked as existing files when saved and before each run. A CUDA or Vulkan build is used just by pointing at its `whisper-cli`. The model is loaded per run (about 0.4 s for large-v3-turbo on a GPU), so none is kept resident.
- 2026-12-16: an RTX 50 (sm_120) needs a whisper.cpp CUDA build with native sm_120 code (`CUDA : ARCHS = 1200` in whisper-cli's log). The official CUDA 12.4 build stops at sm_90: the driver JIT-compiles its kernels, about 30 s each time its compute cache misses. The host machine's build (CUDA 13.5 from pip wheels, VS 2026 BuildTools) is in `%LOCALAPPDATA%\Programs\whisper.cpp-1.9.6-cuda13-sm120`; a whisper.cpp upgrade must be rebuilt the same way.
- Tests: a fake transcriber, a fake `execFile` for the real one; the demo a fake one and two empty files as the paths: never whisper.cpp.
