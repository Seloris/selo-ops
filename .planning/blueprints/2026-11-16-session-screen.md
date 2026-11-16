# Session screen

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-76 — « Écran », a section of the detail between « Conversation » and « Déroulé de la session », shows read-only what Claude Code displays in the terminal of a session that has a screen (`session` BR-34): its text in a fixed-width font, laid out as on the terminal, colours left out, read again every 5 s while the section is unfolded, scrolling sideways rather than wrapping, on a phone too; « Lecture de l'écran… » until the first read, « Rien à l'écran pour l'instant. » when it is empty, « Écran indisponible : Claude Code n'a pas répondu. » when a read fails, the rest of the detail unchanged; any other session has no « Écran » (the desktop app, a terminal, no background job, stopped, closed).
- sessions-live ~ FR-31 — « … and folds « Déroulé de la session », « Fichiers modifiés », … the full screen folds none. » → « … and folds « Écran », « Déroulé de la session », « Fichiers modifiés », … the full screen folds none; a side panel set remembered before « Écran » existed folds it. »
- session + BR-34 — A session has a screen, what Claude Code shows in its terminal, when it is an open CLI session (BR-25) not stopped (BR-26) whose background job id is known and whose background process runs; Selo Ops reads that screen through Claude Code's own log of the job, read-only, never on the 5 s refresh: when « Écran » unfolds in its detail (`sessions-live` FR-76), then every 5 s while it stays unfolded; a log that fails or takes more than 5 s gives no screen.
- session ~ BR-01 — « …and for a session's conversation (BR-27), and Claude Code's list of installed plugins… » → « …and for a session's conversation (BR-27), Claude Code's log of a CLI session's background job, for its screen (BR-34), and Claude Code's list of installed plugins… »

## Business decisions
- Which sessions → those « Arrêter » accepts (open, CLI, job id known, not stopped) whose background process runs (the log is the live job's; no process, nothing to show)
- Colours → left out, plain text laid out as the terminal (the request allows it; one renderer, no colour mapping)
- Place and fold → after « Conversation », folded by default in the side panel (opening it is what runs Claude Code); the full screen folds none (FR-31), so opening it on such a session reads the screen at once
- Failure → one message in the section, retried on the next 5 s read; the detail never breaks

### Decided during build
- A side panel whose folded sections the browser stored before « Écran » existed → folds « Écran » too (the stored list would otherwise open it, and run Claude Code every 5 s, for anyone who ever folded a section)

## Technical defaults
- Route → `GET /v1/sessions/{id}/screen` → the rendered text; `404` unknown session, `409 no_screen` when BR-34 does not hold, `502` when the log fails, exits non-zero or passes 5 s
- Command → `claude logs {jobId}` (prints the recent output and exits, checked with `--help`), argv through `runClaude`, no shell, cleaned env, 5 s; the job id from the live background status file, else the kept link, through `jobIdOf`, as the reply's stop does
- Output → this read keeps the newest 64 KB, set per call (stop and launch keep their 2000 characters)
- Rendering → in the API, a pure function: `CSI n C` and `CSI n X` become n spaces (1 when n is absent), every other CSI, OSC and escape removed, `\r\n` → `\n`, a lone `\r` dropped, a partial sequence at the start of the cut tail dropped; absolute moves (`CSI r;c H`) dropped as the request says
- `hasScreen` on `Session` → `canStop` plus a live `bg` status file of the session, from the status files the list already reads (no process started by the list)
- Runner → a screen reader injected beside the stopper: Claude in the server, a fake in the demo (a seeded ANSI frame, the CLI session `b81e0c44…` already has a live `bg` status and a job id) and in the tests' setup
- Web → a query per session, enabled while « Écran » is unfolded and `hasScreen`, `refetchInterval` the page's 5 s, no retry (a retried timeout would hold `claude` processes 20 s per tick); a `<pre>` scrolling sideways
- OpenAPI handoff regenerated with the api stage

### Decided during build
- Rendering → the output played on a grid of rows instead of stripped: an absolute move (`CSI r;c H`) sets row and column, text overwrites cells, a line end starts the next row, a lone `\r` returns to the row's start (no longer dropped), `CSI n C` moves n columns, `CSI n X` blanks n cells, `CSI K` and `CSI J` clear what they cover; the text before the first absolute move (a cut tail's partial row) is dropped (dropping the moves merges a frame's rows into one line, and frames redrawn over each other into one another; the orchestrator's render note, then the review)
- Partial sequence at the start of a cut tail → the reader starts a cut output (64 KB reached) at its first escape; the renderer is not told the output was cut (any letter ends a CSI, so guessing from the first characters eats real text)
- Route's body → JSON `{ text }`, the `SessionScreen` schema (the front's client reads JSON)
- Rendered text → each line's closing spaces and the blank lines around the text dropped, so an empty screen is an empty text (« Rien à l'écran pour l'instant. ») and a trailing erase never widens the frame
- Counts of a move or an erase, and the column → capped at 1000 (a broken sequence never makes a huge text); one column per code point, a wide character shifts the rest of its row (a shortcut, said in the code)
- Section's look → the neutral hue of « Réglages » and the terminal icon, no new token; a failed read shows its message in place of a frame read before (FR-76 says it on a failed read)

## Stages
1. api — `feat(session-screen): api — a CLI session's screen read from claude logs`
2. web — `feat(session-screen): web — « Écran » section in the session detail`

## Tests
- api: renderer (`ESC[134C` → 134 spaces, `ESC[5X` → 5, no count → 1, SGR and `ESC[48;3H` removed, CRLF, lone CR, partial sequence at the start); route: 200 with the fake's text and args `logs {jobId}`, 409 for an app, a terminal, a stopped, a closed session and no live process, 502 on error, timeout and non-zero exit, the 64 KB tail; `hasScreen` in the list; demo seed: one session has a screen
- web: `detailSections` default folds « Écran » in the panel; no component test (the front's rule)
- browser: demo, the CLI session `b81e0c44…`: « Écran » folded, unfolded shows the frame in monospace and reads again every 5 s; an App session has none; 375 px scrolls the frame sideways with no page scroll; 1280 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
