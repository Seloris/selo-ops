# CLI sessions

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- session + BR-25 — A session's origin is « CLI » for a background session of Claude Code (one `claude --bg` started, Selo Ops' launches among them, BR-24), « App » for one the desktop app started (BR-11), none otherwise (a terminal session, or one Selo Ops never saw running); as the desktop link, the origin, the background job's id and the Remote Control id are read from Claude Code's status file of the running process and kept once seen, since the file goes with the process (Claude Code stops an idle background session's process after about an hour); a session Selo Ops launched is known from its launch; a session outside selo gets them from its status file on each read, kept nowhere.
- session + BR-26 — Selo Ops stops a CLI session on « Arrêter » or on « Archiver » (`sessions-live` FR-64, FR-65) through Claude Code's own stop of a background job, never by ending its process (Claude Code's supervisor restarts a process that dies); a session so stopped is « Arrêtée » whatever its run's phase, until a new run of the session starts; a session of another origin, one ended in Claude Code, or whose job id is unknown, is never stopped.
- session ~ BR-02 — « … or its turn ended without the export knowing (BR-23): « Attend ta réponse » » → « … or its turn ended without the export knowing (BR-23), or Selo Ops stopped it (BR-26): « Attend ta réponse » »
- session ~ BR-24 — « … a Claude Code session in the background, its command as its first prompt, Remote Control on and named « {projet} · {demande} », with the person's own permission settings unless « Mode auto » asks for Claude Code's auto mode; it is then read from the export like any other session. » → « … a Claude Code session in the background, under a session id Selo Ops gives it, its command as its first prompt, Remote Control on and named « {projet} · {demande} », editing the folder it starts in (never moved to a worktree of its own, as Claude Code does by default with a background session before its first edit), with the person's own permission settings unless « Mode auto » asks for Claude Code's auto mode; it is recorded as a CLI session at once (BR-25) and then read from the export like any other session. »
- sessions-live + FR-63 — The row, the card and the detail show the session's origin (`session` BR-25) as a small neutral tag « CLI » or « App » after the type of work, nothing when the origin is unknown.
- sessions-live ~ FR-20 — « « Ouvrir dans Claude Code » opens a session the desktop app started directly in the Claude app (`session` BR-11), with a toast reading only « Ouvert dans Claude »; any other session gets `claude --resume {id}` copied » → « « Ouvrir dans Claude Code » opens a session the desktop app started directly in the Claude app (`session` BR-11), and a session whose Remote Control id is known (a CLI session, `session` BR-25) in the Claude app through Remote Control, with a toast reading only « Ouvert dans Claude »; any other session gets `claude --resume {id}` copied »
- sessions-live + FR-64 — « Arrêter », on the card and in the detail of an open CLI session not stopped yet (`session` BR-26), stops it with the toast « Session arrêtée »; on a session that works or waits on the person, a confirmation « Arrêter la session ? » naming its state comes first; the session stays listed, « Arrêtée », and a failed stop shows its error.
- sessions-live + FR-65 — « Archiver » on an open CLI session not stopped yet stops it first (`session` BR-26), then archives it: its confirmation reads « Arrêter et archiver ? », asked when the session works or waits on the person, or when FR-22 asks one for its note or its flag, its button « Arrêter et archiver »; a finished one is stopped and archived without a question; a failed stop archives nothing and shows its error.
- sessions-live ~ FR-15 — « an « Arrêtée » session with no error shows « Interrompue, sans message d'erreur ». » → « an « Arrêtée » session with no error shows « Interrompue, sans message d'erreur », or « Arrêtée depuis Selo Ops » when Selo Ops stopped it (`session` BR-26). »
- sessions-live ~ FR-13 — « and the « Ouvrir », « Action suivante », « Note », « Marquer comme importante » and « Archiver » buttons. » → « and the « Ouvrir », « Action suivante », « Note », « Marquer comme importante », « Arrêter » (a CLI session, FR-64) and « Archiver » buttons. »
- session ~ BR-01 — « … and its own data (archives, notes, desktop links) lives apart. … » → « … and its own data (archives, notes, session links, stops) lives apart. … »
- sessions-live ~ Non-goal: « … starts a new one from the launch recap (FR-61), archives, keeps a note and flags; … » → « … starts a new one from the launch recap (FR-61), stops a CLI session (FR-64), archives, keeps a note and flags; … »

## Business decisions
- « Archiver » on a CLI session → always stops it first, one rule (the « faux en cours » leave the list for good); the confirmation only when it works, waits, or FR-22 asks one.
- Origin tag → « CLI » / « App », nothing for a terminal session or an unknown origin (the `session` glossary gains « origine »).
- « Ouvrir » → an App session's own link wins; a known Remote Control id opens the Claude app through Remote Control (tested by the person on a CLI session); the resume command only without either.
- A stopped session → « Arrêtée » until a new run, « Arrêtée depuis Selo Ops » as what is awaited (the glossary gains « arrêt »).
- No `claude agents --json` on the 5 s refresh → the status file and Selo Ops' own records give everything; a session started and stopped while Selo Ops was off keeps no origin (accepted).

### Decided during build
- A CLI session ended in Claude Code → never stopped: « Arrêter » answers 409 `session_closed`, and « Archiver » archives it without a stop (its process is gone, Claude Code would refuse the stop; BR-26 says it).
- A background session outside selo → its origin and Remote Control link read from its status file on each read, « Arrêter » through the same job id, the stop tied to its run (it then leaves the list with its process; BR-25 says it).

## Technical defaults
- Launch → `claude --bg --remote-control {name} --session-id {uuid} --settings {"worktree":{"bgIsolation":"none"}} [--permission-mode auto] {command}`; the launch's answer carries the session id, recorded at once with origin CLI. To confirm at the build: `--session-id` accepted beside `--bg`.
- Storage → one table for what the status file gives a session once seen (origin, job id, Remote Control id), the export's sessions only, replacing `desktop_session_links` through a migration; one table for a stop, tied to the run it was made on, as an archive.
- Stop → `claude stop {jobId}` through `CLAUDE_BIN`, no shell, 30 s at most; `POST /v1/sessions/{id}/stop` (409 for a session that is no CLI one, already stopped or with no job id; 502 with Claude Code's words on a failed stop); `PUT /v1/sessions/{id}/archive` stops a CLI session first and answers the stop's error without archiving.
- Contract → `origin` (`cli`, `app`, null), `remoteControlLink` (`claude://claude.ai/code/{bridgeSessionId}`) and `isStopped` on `Session`; a session outside selo computes them from the status file on each read, never stored, as its desktop link.
- Demo → a fake stopper; seeded CLI sessions with their job id and Remote Control id, one stopped.
- Built after cli-launch's spec merge: its `+ BR-24`, `+ FR-60`…`62` and Non-goal line are this delta's "before".

### Decided during build
- `--session-id` beside `--bg` → used as planned, confirmed in Claude Code's help alone (a general option; `--bg --resume` keeps an id), not on a live launch, which would start a real session: the person's first launch confirms it.
- The job id at launch → the id `claude --bg` prints is kept as the job id when it is a plain token (`[A-Za-z0-9_-]`, as a Remote Control id is `session_…`), the status file's value winning once seen; anything else is read from the status file alone.
- The migration → three files, so that drizzle-kit never asks a rename question and no desktop link is lost: `session_links` created, the desktop links copied into it with the App origin, `desktop_session_links` dropped.
- A stop's failure → `claude_not_found` 502 and `stop_timeout` 504 beside `stop_failed` 502, as the launch's.
- One process helper → `src/shared/claude.ts` runs one Claude Code command to its end (no shell, the output's tail, the tree ended on a timeout) for the launcher and the stopper; `killTree`, `runEnvOf` and `Spawn` moved there from the questions runner.
- An App session with a Remote Control id → both links given (`desktopLink`, `remoteControlLink`); the web picks, the app's first.
- `canStop` on `Session` (review) → the API says what its stop accepts (open CLI session, job id known, not stopped yet), so the web never offers « Arrêter », nor says « Arrêter et archiver ? », on a session whose job id it cannot know.
- A stop's error (review) → the web says why in French by the problem's code (`stop_timeout`, `claude_not_found`, `stop_failed`, the 409 refusals), Claude Code's words as the detail, as the launch does (FR-62).
- One stop at a time (review) → the API refuses a second stop of a session while the first runs (`already_stopped`), and the web disables « Arrêter » and « Archiver » on the session whose action runs.
- The origin tag (review) → the shared `Tag` with a new `size="sm"`, no hover hint (FR-63 names none).
- cli-launch's spec merge (review) → still pending when this build reached its merge: `~ BR-24` is `missing` until it lands; the person decides (see the report).

## Stages
1. api — `feat(cli-sessions): api — session origin, Remote Control link, stop of a CLI session, archive that stops`
2. web — `feat(cli-sessions): web — origin tag, « Ouvrir » through Remote Control, « Arrêter » and the archive that stops`

## Tests
- api: the launch arguments carry the session id and the isolation setting, the launch records its session as CLI; origin, job id and Remote Control id kept once seen and still given once the status file is gone; the stop refused for an App session, a stopped one or one with no job id, run through the stopper, the session « Arrêtée » until a new run; the archive stops a CLI session first and keeps nothing on a failed stop; link precedence (app, Remote Control, none).
- web: pure helpers: the open link choice, the archive confirmation's wording for a CLI session, the origin label.
- browser (demo, 1280 and 375 px): a CLI session's tag in the row, the card and the detail; « Ouvrir » on it shows « Ouvert dans Claude »; « Arrêter » on a working CLI session asks, then the row reads « Arrêtée » with « Arrêtée depuis Selo Ops »; « Archiver » on a working CLI session asks « Arrêter et archiver ? »; an App session shows no « Arrêter » and archives as before.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
