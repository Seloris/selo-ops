# Bugs screen

Pages: `bugs` (new, `Route: /bugs`) · Domain: `bug-monitor`, `session`, `app` · Components: `api`, `web`

## Spec delta
- bugs + FR-01 — The page lists the bug list's entries (`bug-monitor` BR-06) newest first, each with its title, its status (« ouvert », « lancé », « corrigé », « écarté », each in its own colour), its project (« Aucun projet » when none) and its age, read again every 5 s; an entry that cannot be read is left out, an empty or missing list says « Aucun bug noté par le moniteur », and a failed refresh after a first load keeps the list as last read under a message saying so.
- bugs + FR-02 — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: title, status, project and folder, its dates, the session it was found in as a link that opens that session in Sessions live, then its description, evidence and fix prompt formatted as `sessions-live` FR-85 renders Claude's Markdown; a bug no longer in the list says so.
- bugs + FR-03 — The detail of an « ouvert » bug offers « Envoyer au moniteur » (`bug-monitor` BR-07), disabled with its reason while the bug has no project, or « Moniteur de bugs » or « Lancer les sessions en CLI » is off (`settings` BR-05); a sent bug turns « lancé » with « Envoyé au moniteur : la session de correction apparaîtra sous lui dans Sessions live », and a refused or failed send keeps it « ouvert » and says why under the button.
- bugs + Non-goal: « Setting a bug « corrigé » or « écarté », editing or deleting it, or sending a « lancé » bug again: the page reads the list and sends fixes only. »
- bug-monitor + BR-07 — On the person's « Envoyer au moniteur » (`bugs` FR-03), for an « ouvert » bug with a project, Selo Ops sets the bug « lancé » with its date of last change and queues a fix request (the bug's id) with the monitor's events, sent in the same prompt as they are (BR-04); on it the monitor reads that bug from the list and starts one child session through Selo Ops' launch, itself named as the parent (`session` BR-38): `/selo-flow:pilot` with the bug's fix prompt, asked to reproduce the bug before fixing it, `--worktree --autonomous`, in auto mode, in the bug's project checkout, so that the fix runs in its own worktree and shows under the monitor in Sessions live.
- bug-monitor ~ BR-05 — « a bug the list already holds as « ouvert » is not added again, … the monitor writes nothing but new entries, fixes nothing, starts no session and commits nothing. » → « a bug the list already holds as « ouvert » or « lancé » is not added again, … the monitor writes nothing but new entries, fixes nothing itself, starts no session but the fixes the person sends it (BR-07), and commits nothing. »
- bug-monitor ~ BR-06 — « (« ouvert » when written; « lancé », « corrigé » and « écarté » set later by the person) » → « (« ouvert » when written; « lancé » once the person sends it to the monitor, BR-07; « corrigé » and « écarté » set later by the person) »
- bug-monitor - Non-goal: « The screen that lists the bugs and launches their fixes: the monitor only writes the list. »
- bug-monitor - Non-goal: « A monitor that fixes or launches anything, or several monitors. »
- bug-monitor + Non-goal: « A monitor that fixes anything itself, starts a fix the person did not send it, or several monitors. »
- session ~ BR-24 — « for an orchestrator, the child sessions it asks for (BR-39), or the bug monitor (`bug-monitor` BR-02), while » → « for an orchestrator, the child sessions it asks for (BR-39), the bug monitor (`bug-monitor` BR-02), or for it, the fix sessions the person sends it (`bug-monitor` BR-07), while »
- session ~ BR-38 — « because that session or an orchestrator (BR-39) named itself in the launch as the parent » → « because that session, an orchestrator (BR-39) or the bug monitor (`bug-monitor` BR-07) named itself in the launch as the parent »
- session ~ BR-40 — « named its parent (an orchestrator's, BR-38) » → « named its parent (an orchestrator's or the bug monitor's, BR-38) »
- app ~ FR-03 — « « Projets », « Stats » and « Debug » … « Stats » the stats page, and « Debug » » → « « Projets », « Stats », « Bugs » and « Debug » … « Stats » the stats page, « Bugs » the bugs page (`bugs` FR-01), and « Debug » »

## Business decisions
- Where? → A page « Bugs » at `/bugs`, a header tab between « Stats » and « Debug », list and detail side by side (one more view of Selo Ops, reached like the others).
- Which list? → The one the running API's monitor writes (its configured folder), all projects together; a worktree's API or the demo shows its own (one monitor, one list: the screen and the monitor can never disagree on the folder).
- « Envoyer au moniteur » → queued to the monitor with its events, the bug « lancé » at once; the monitor, not Selo Ops, starts the fix as its child, pilot autonomous in a new worktree of the bug's project, reproduce first (the request; a busy monitor gets it at its turn end; « lancé » prevents a double send and a duplicate entry).
- The fix session's « Job done » → archived under the monitor like an orchestrator's child (BR-40) and still an event the monitor analyses (BR-03), so that it notes what the fix left broken.
- « corrigé », « écarté », re-send → left out (not asked; a status change is the next work).

### Decided during build
- An « ouvert » bug with no project → « Envoyer au moniteur » shown disabled with « Ce bug n’appartient à aucun projet de Selo Ops », not hidden; FR-03 of the delta says so (the browser scenario asks for the button disabled with its reason there, and the person sees why it cannot be fixed from Selo Ops).

## Technical defaults
- Routes → a `bugs` feature: GET `/v1/bugs` (the list, the switches' state for FR-03) and POST `/v1/bugs/{id}/send`; contracts and handoff regenerated.
- Reading → every `*.json` of `config.bugMonitor.bugsDir`, each parsed with zod (unknown keys kept on rewrite), a bad file skipped and logged; the id checked against the strict `{YYYYMMDD-HHmmss}-{n}` pattern and a listed file, never joined raw (path traversal).
- Send → 404 unknown, 409 not « ouvert », 422 no project or a switch off; the file rewritten with `status: "launched"` and `updatedAt` only, then queued; a failed queue write restores the file.
- Queue → `bugMonitorState.events` becomes a union (session event | fix request), old records parsed as session events; the prompt keeps `BUG_EVENTS_TITLE` (`session` BR-10) and lists fix requests under their own heading with the bug's id and file path; a queued request goes to a new monitor (BR-02).
- Monitor's instructions → a fix rule using `launches.prompt.ts`' `launchCallOf` (exported), as the orchestrator's; the monitor's children already archive on « Job done » (`how: "named"`), no code there.
- Demo → the seed writes a few bug files (open with and without a project, launched, fixed) into the demo's bugs folder.

### Decided during build
- The list's response → `{ bugs, isBugMonitorOn, isCliLaunchOn }` (the two switches FR-03 needs, in the one poll).
- An entry whose `id` is not its file's name → left out, as an unreadable one (the send finds a bug by its file, so the list and the send never disagree); a bad file is logged once per file and process, not on every 5 s refresh.
- Several 422 causes at once → the first of: no project, « Moniteur de bugs » off, « Lancer les sessions en CLI » off (the bug's own state before the settings).
- Two sends of one bug at once → the switches read first, then the read, the checks and the rewrite with nothing awaited between them: the second sees « lancé » and gets 409.
- The fix child's launch → title the bug's title, command `/selo-flow:pilot {fixPrompt} Reproduce the bug first, then fix it. --worktree --autonomous`, the project id found by the monitor through GET /v1/projects from the bug's `project.folder` (the request carries only the bug's id and file, as the default says).
- The demo's bug list → always its own temporary folder, `BUGS_DIR` no longer read by the demo (it now writes entries there, never into a real list); « Moniteur de bugs » seeded on and the CLI mode left off, so that the browser test sees the disabled reason, then turns the CLI mode on in « Réglages » to send.
- Tests → the bug list's folder per test context (it was one fixed temporary folder shared by every test file).
- The detail in the address → `/bugs?bug={id}`, as Sessions live keeps `?session=`; the session link opens `/?session={id}`.
- A refused send → worded in French from the problem's code (no project, a switch off, no longer open, gone), any other failure with its message.
- Status colours → four tokens of their own, `--bug-open` coral, `--bug-launched` sky, `--bug-fixed` emerald, `--bug-dismissed` slate, light and dark in overrides.css (amber and rose stay for what waits on the person).
- The texts' Markdown → the sessions' `MessageMarkdown` reused, listed in web/CLAUDE.md's imports across features.

## Stages
1. api — `feat(bugs-screen): api — the bug list's routes and « Envoyer au moniteur » queued to the monitor`
2. web — `feat(bugs-screen): web — the « Bugs » page, its list, its detail and « Envoyer au moniteur »`

## Tests
- api: list newest first, bad and non-JSON files skipped, missing folder empty; send: 404, 409, 422 each case, bad id refused, file rewritten with status and date only, request queued and kept across a restart, handed to a new monitor; the prompt holds events then fix requests under the same title; instructions hold the launch call with the parent and the pilot command.
- web: Vitest on the pure send-availability rule (reason per case) and the status label and colour.
- browser (demo): « Bugs » tab, list, detail, session link, send on an open bug → « lancé », button disabled with reason for no project and switch off; 1280 and 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
