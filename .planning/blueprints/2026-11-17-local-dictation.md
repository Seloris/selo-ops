# Local dictation

Pages: none (every text field, through `app`) · Domain: `app`, `settings` · Components: `api`, `web`

## Spec delta
- app ~ FR-19 — « the recording goes to OpenAI (`settings` BR-07) and Selo Ops keeps none of it. » → « the recording is transcribed on this machine by the person's Whisper model (`settings` BR-07) and Selo Ops keeps none of it. »
- app ~ FR-20 — « « Ajoute ta clé OpenAI dans Réglages pour dicter. » while no key is saved (FR-21); … a failed transcription its reason (« Clé OpenAI refusée. », « Transcription impossible, réessaie. ») » → « « Indique ton modèle Whisper dans Réglages pour dicter. » while the program or the model of « Dictée » is not set (FR-21); … a failed transcription its reason (« Whisper introuvable, vérifie Réglages. » when the program or the model saved is gone, « Transcription impossible, réessaie. » otherwise) »
- app ~ FR-21 — « holds « Clé API OpenAI », a masked field, and « L'audio dicté est envoyé à OpenAI pour être transcrit ; Selo Ops n'en garde rien. »; once a key is saved it shows « Clé enregistrée » and « Supprimer » instead, never the key (`settings` BR-07); » → « holds « Programme whisper.cpp » and « Modèle Whisper », each the full path of a file on this machine, an emptied field removing it, and « L'audio dicté est transcrit sur cette machine ; Selo Ops n'en garde rien. »; a path that is not the full path of an existing file is refused by « Enregistrer », the window kept open with « Fichier introuvable : {chemin} » (FR-11, `settings` BR-07); »
- app + Non-goal: « Transcription by a hosted service: the audio of a dictation never leaves this machine. »
- app + Non-goal: « Installing whisper.cpp or converting a model from Selo Ops: the person names a program and a ggml model already on this machine. »
- settings ~ BR-07 — « The OpenAI key of « Dictée » is a setting of Selo Ops itself, kept in its own data, never in Claude Code's settings file, whose `env` every session receives; no browser ever reads it back, only whether one is saved, and it leaves the machine only with a dictation's audio, to OpenAI. » → « The program and the model of « Dictée » are settings of Selo Ops itself, kept in its own data, never in Claude Code's settings file; each is the full path of an existing file on this machine, checked when saved; a dictation's audio is transcribed by that program with that model on this machine and never leaves it. »

## Business decisions
- Which engine? → whisper.cpp's `whisper-cli`, run by the API once per dictation (the request wants a custom Whisper model on this Windows machine: whisper.cpp has Windows builds, CUDA ones for the RTX 4070 Ti, no Python stack; run per dictation, nothing else to keep running beside the API the desktop app starts; a model load of a few seconds per dictation is the price).
- How does the person point to their model? → « Réglages › Dictée » holds two full paths, the `whisper-cli` program and the ggml model file (a custom model is any ggml file, a fine-tune converted with whisper.cpp's script included; no such file was found on this machine, so the person names it).
- OpenAI kept as a fallback? → No: removed, its key field and its saved key with it (the request says "instead of" and "no API key"; two engines mean two paths and a key nobody wants).
- Where is the audio turned into what Whisper reads? → In the browser, the recording decoded and resampled to 16 kHz mono WAV before it is sent (whisper.cpp reads WAV with no ffmpeg; the browser already decodes webm and mp4).
- Not set, gone, failed? → three messages (FR-20): set the model in « Réglages », a saved path gone, any other failure (the person knows which one to fix).

## Technical defaults
- Route → `POST /v1/transcribe` kept, `audio/wav` only (400 otherwise or empty), 25 MB kept (10 min of 16 kHz mono 16-bit ≈ 19.2 MB) → `{ text }`.
- Run → `execFile` of the program, no shell, `windowsHide`, args `-m {model} -f {wav} -l auto -nt -np` (`-l auto` for FR-19's detected language; whisper.cpp defaults to English), stdout trimmed is the text; the WAV a temp file removed in `finally`; 5 min → killed, `504 dictation_timeout` (first load plus 10 min of audio on a CPU build); a non-zero exit → `502 dictation_failed`, stderr never in the answer.
- Errors → no path saved → `409 dictation_not_configured`; a saved path gone (checked before the run, or `ENOENT`) → `409 dictation_whisper_missing`.
- Settings → two `app_settings` rows `whisperProgram` and `whisperModel`; `PATCH /v1/settings` `seloOps.whisperProgram|whisperModel` (a trimmed absolute path of at most 500 characters to an existing file, else `400` naming it; null removes); `GET` gives both, nullable (paths are no secret), replacing `hasOpenaiKey` and `openaiKey`; handoff regenerated.
- The saved OpenAI key → deleted by a custom SQL migration (like `0016`), so no secret outlives BR-07.
- Transcriber → still injected into `createApp`; tests and the demo use the fake; the demo seeds both paths through the repository.
- Concurrency → none: one person dictates; two at once only run slower.
- Web → `decodeAudioData`, then an `OfflineAudioContext` at 16 kHz mono, then a pure helper encoding PCM16 WAV; the `shared/lib` dictation context says whether both paths are set instead of whether a key is.
- Desktop → no stage: the API it starts runs `whisper-cli` hidden.

### Decided during build
- Where is a saved path gone found? → in the dictation service before each run (a stat, a folder counted as gone), the same check as the save's; an `ENOENT` of the run maps to the same `409` (one helper `isFile`, two callers).
- How does a refused path answer? → `400 validation_failed` keyed `body.seloOps.whisperProgram` or `body.seloOps.whisperModel`, `File not found: {path}`, checked before Claude Code's settings file is written, so a refused save writes nothing (`settings` BR-05).
- What does the demo seed as paths? → two empty files in its scratch folder (`whisper/whisper-cli.exe`, `whisper/ggml-demo.bin`), so the existence check holds while its transcriber stays a fake.
- How do the tests reach `execFile`? → injected into the whisper transcriber, as `runClaude` takes its `spawn`.
- How does the window learn which path was refused? → the save's problem kept as its error's `cause`; `refusedPaths` reads the field errors and takes each path from the changes that save sent, said under its field while the general save error stays hidden.
- What are the two notes renamed? → `noKey` → `noWhisper`, `keyRejected` → `whisperMissing` (their codes `dictation_not_configured`, `dictation_whisper_missing`).
- Whisper fields → plain text fields, 500 characters at most, no file picker (a browser gives no full path).
- Output past `execFile`'s 1 MB buffer → `502 dictation_failed`, not a timeout (review).

## Stages
1. api — `feat(local-dictation): api — dictation through whisper.cpp on this machine, OpenAI and its key gone`
2. web — `feat(local-dictation): web — WAV built in the browser, the Whisper paths in « Réglages »`

## Tests
- api: the fake's text for a WAV; 400 on another type or an empty body; 413 over 25 MB; 409 with no path, 409 missing with a path gone; the run on a mocked `execFile` (its args, a non-zero exit → 502, a timeout → 504, `ENOENT` → 409 missing); both paths set, cleared by null, returned by `GET`; a relative or non-existent path → 400; `openaiKey` refused by the strict body; the migration leaves no `openaiKey` row.
- web: Vitest on the WAV encoder (header, sample count, clipping to 16 bits) and on why dictation cannot run (no path set); `settingsForm` counting a path as a change.
- browser (demo): « Dictée » shows both fields at 1280 and 375 px, a non-existent path refused with its message, an emptied one removed; with no path, a press on « Dicter » says to set the model; a real dictation by hand with the person's `whisper-cli` and model (the pane has no microphone), and once in the desktop window.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: demo at 1280 px passed (both fields shown, a missing and a relative path refused with « Fichier introuvable : {chemin} », emptied paths removed, « Dicter » then says to set the model); 375 px not reached (the browser window kept its minimum width); a real dictation not run (no whisper.cpp nor model on this machine, no microphone in the test browser)
- [x] Spec merged
