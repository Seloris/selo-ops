# Dictation

Pages: none (every text field, through `app`) · Domain: `app`, `settings` · Components: `api`, `web`

## Spec delta
- app + FR-19 — Every text field on several lines (a reply, an answer to a wait, a new session's request, a question to a project) carries at its bottom right a microphone button « Dicter » (`aria-pressed` while it records): a press asks the browser for the microphone and records, the button reading « Arrêter la dictée » with the time elapsed; a second press, or 10 minutes, stops it and releases the microphone, the button reads « Transcription… », then the text heard, its language detected, is inserted at the cursor in place of the selection, a space before it when needed, within the field's length limit, never sent, so that the person reads it before sending; the recording goes to OpenAI (`settings` BR-07) and Selo Ops keeps none of it.
- app + FR-20 — Where dictation cannot run, the button shows dimmed and a press says why under the field instead of recording: « La dictée demande une connexion sécurisée (HTTPS ou localhost). » on a page served otherwise or a browser that cannot record, « Ajoute ta clé OpenAI dans Réglages pour dicter. » while no key is saved (FR-21); a refused microphone says « Micro refusé par le navigateur. », a failed transcription its reason (« Clé OpenAI refusée. », « Transcription impossible, réessaie. »), the field's text untouched; a disabled field disables its button.
- app + FR-21 — The « Dictée » section of « Réglages » holds « Clé API OpenAI », a masked field, and « L'audio dicté est envoyé à OpenAI pour être transcrit ; Selo Ops n'en garde rien. »; once a key is saved it shows « Clé enregistrée » and « Supprimer » instead, never the key (`settings` BR-07); saved with the others by « Enregistrer » (FR-11) and usable even when the settings file is unreadable (FR-12).
- app ~ FR-08 — « then four sections in this order, each saying under its title when it applies: « Réponses » (FR-18) and « Lancement » (FR-13), « Tout de suite »; » → « then five sections in this order, each saying under its title when it applies: « Réponses » (FR-18), « Lancement » (FR-13) and « Dictée » (FR-21), « Tout de suite »; »
- app ~ FR-12 — « « Enregistrer » disabled until a setting of « Réponses » or « Lancement » changes (FR-13, FR-18) » → « « Enregistrer » disabled until a setting of « Réponses », « Lancement » or « Dictée » changes (FR-13, FR-18, FR-21) »
- app + Non-goal: « Dictation in a field on one line (a search, a name): only the text fields on several lines carry the button. »
- settings + BR-07 — The OpenAI key of « Dictée » is a setting of Selo Ops itself, kept in its own data, never in Claude Code's settings file, whose `env` every session receives; no browser ever reads it back, only whether one is saved, and it leaves the machine only with a dictation's audio, to OpenAI.

## Business decisions
- Which engine? → OpenAI, hosted, `gpt-4o-mini-transcribe` (it takes the recorder's webm and mp4 as they are, one HTTPS call, nothing to install; whisper.cpp needs a binary, a model and ffmpeg to turn webm into WAV, faster-whisper needs Python; about $0.003 a minute; the audio leaves the machine, which « Dictée » says, as the prompts already go to Anthropic).
- Where does the key live? → « Réglages », section « Dictée », in Selo Ops' own data, write-only (the request's "API key in settings"; Claude Code's `env` would hand it to every session).
- Which fields? → The four text fields on several lines, through the shared field (one place; one-line fields hold searches and names).
- The button where dictation cannot run (an insecure page, no key)? → Shown dimmed, a press says why (a hover title never shows on a phone; a hidden button leaves the person wondering where dictation went).
- How is the text inserted? → At the cursor, never sent, language detected (the person mixes French and English terms; reading before sending catches a mishearing).

## Technical defaults
- Route → `POST /v1/transcribe` (the request's `/api/transcribe` is the browser's path behind the proxy): the audio as the raw body with the recorder's type (webm, mp4, ogg), 25 MB at most (OpenAI's limit) → 413, another type or an empty body → 400; answers `{ text }`; FR-14 already keeps foreign pages off this paid route.
- Upstream → Node's own `fetch`, `FormData` and `Blob` to OpenAI's transcription endpoint, the model one constant, a file name whose extension matches the type (OpenAI reads the format from it), 60 s → 504; no SDK, no new dependency; no key → 409 `dictation_not_configured`; OpenAI's 401 → 502 `dictation_key_rejected`, any other failure → 502 with its status; neither the key nor the audio is ever logged.
- The key → one `app_settings` row (like the VAPID keys); `PATCH /v1/settings` `seloOps.openaiKey` (a trimmed string of 1 to 200 characters sets it, null removes it), `GET` gives `seloOps.hasOpenaiKey` only; handoff regenerated.
- Transcriber → injected into `createApp` like the launcher and the pusher: tests and the demo use a fake, never OpenAI; the demo seeds a key and its fake answers a fixed French sentence.
- Web wiring → a context in `shared/lib` (like `appHeader.ts`) provided once by the app shell, giving the shared `TextArea` the transcribe call and whether a key is saved (from the settings query `useCliLaunchQuery` already reads); the four forms unchanged.
- Insertion → a pure helper (selection replaced, a space when needed, the field's `maxLength` kept), applied through the native value setter and an `input` event so the caller's `onChange` runs (setting `.value` alone does not).
- Recorder → `MediaRecorder` with the browser's default type (webm/opus on Chrome, mp4 on Safari), its tracks stopped at the end.
- Desktop → no stage: wry adds no permission handler unless asked, so WebView2 shows its own microphone prompt on `localhost`; checked by hand; a stage under « Decided during build » only if the microphone is denied.

### Decided during build
- The model id → `gpt-4o-mini-transcribe` kept, with a multipart body of `model` and `file` and a JSON answer `{ text }` (seen in OpenAI's own OpenAPI document, in its request examples; the docs page refused the fetch and the model enum was not read: unverified against a real call).
- The upstream tests' fake fetch → `vi.stubGlobal("fetch")`, no fetch parameter on the transcriber (an option the server never sets).
- The recorder's type → its parameters (`;codecs=opus`) dropped before the check (MediaRecorder sends them); webm, mp4 and ogg only.
- A body over 25 MB → the shared error handler maps the body parser's limit to `413 payload_too_large` (it was a 500, logged).
- OpenAI unreachable, or an answer with no text → `502 dictation_failed`; no answer in 60 s → `504 dictation_timeout`; never OpenAI's own message (it echoes the key).
- The button while it records → neutral text with the stop icon and « 0:12 », no rose (`web` CLAUDE.md keeps amber and rose for what waits on the person); a note under the field stays until the next press.
- Nothing heard → the field left as it is; the space only before the text, as FR-19 says, none after.
- A key removed elsewhere (the API's `409 dictation_not_configured`) → « Ajoute ta clé OpenAI dans Réglages pour dicter. »
- « Supprimer » → the masked field shows again, a key typed there replaces the saved one on « Enregistrer »; no undo but « Annuler ».
- The app shell reads whether a key is saved through `useCliLaunchQuery` (`web` CLAUDE.md "Across features" updated); outside the shell `TextArea` has no button.
- Any microphone failure (refused, none, busy) → « Micro refusé par le navigateur. » (FR-20 names no other; « Transcription impossible » would mislead); a recorder the browser refuses to build → « Transcription impossible, réessaie. ».
- A key's failed write → a plain `500 settings_write_failed` (the query's error holds its parameters, the key with them, and a 500 is logged).
- Stage 2 committed before the browser test, its fixes after (another session's sub-sessions work was about to need `fr.json` and `schema.d.ts`, shared with this stage).

## Stages
1. api — `feat(dictation): api — POST /v1/transcribe through OpenAI, the key in « Réglages »`
2. web — `feat(dictation): web — « Dicter » in every text field, « Dictée » in « Réglages »`

## Tests
- api: the fake's text for webm and mp4; 409 with no key; 400 on another type or an empty body; 413 over 25 MB; the upstream mapping on a fake fetch (401 → key rejected, 500 → 502, timeout → 504); the key set, cleared by null, never in `GET` (only `hasOpenaiKey`), saved beside an unreadable settings file.
- web: Vitest on the insertion helper (cursor, selection, spacing, `maxLength`) and on why dictation cannot run (insecure page, no recorder, no key); `settingsForm` counting the key as a change.
- browser (demo): « Dictée » in « Réglages », a key saved → « Clé enregistrée », « Supprimer » removes it; the button in the four fields at 1280 and 375 px; with no key, a press says to add one; recording and insertion by hand (the pane has no microphone), and once in the desktop window.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [ ] Browser test
- [ ] Spec merged
