# Session title

Pages: `sessions-live`, `stats`, `workbench` · Domain: `session`, `app`, `desktop`, `researcher` · Components: `api`, `web`

## Spec delta
- session + BR-75 — A session's title, wherever Selo Ops names a session (Sessions live's list, card and detail, the projects page's live sessions, the Stats page's top sessions, the notifications of `app` FR-05 and `desktop` FR-06, a ticket's sessions, a bug report's research), is the first found of: its name (BR-37), prefixed with « #{n} » when it is linked to ticket #n (`ticket` BR-11) and does not already hold « #{n} »; a landing's « Merge {worktree} », a release train's « Merge {premier worktree} +{n−1} » (BR-53, BR-56); its linked ticket's « #{n} {titre du ticket} »; the title of the blueprint its runs name; its first request (its launch's, BR-36, else its first main run's that is not one of Selo Ops' own prompts, BR-10), without the leading slash command (« /selo-flow:pilot »), without the run of selo's options that ends it (« --questions none »; a « --word » inside its sentence kept), its first sentence only, a request that is only a blueprint's path reading as that blueprint's name (its file's name without its date and extension), an empty one reading as BR-10 says; it holds no type of work and is cut at a word within 60 characters, « … » marking the cut; Selo Ops computes it on each read, stores none and asks no model, so that a new prompt or reply never renames the session.
- sessions-live ~ FR-86 — « A named session (`session` BR-37) shows its name in place of its request as its title in the rows, the cards and the centre, the request staying under the name in the card and the centre (« Demande : … ») and whole on hover in a row; the search (FR-07) finds the name and the request alike. » → « A session shows its title (`session` BR-75) in the rows, the cards and the centre, a cut one showing on hover its name whole, else its request; its request (`session` BR-10) shows under the title in the card and the centre (« Demande : … ») when the two differ, and whole on hover in a row; the search (FR-07) finds the title, the name and the request alike. »
- sessions-live ~ FR-19 — « …a named session's request (FR-86) and a note written before (`session` BR-21) sit under it… » → « …the session's request when it differs from its title (FR-86) and a note written before (`session` BR-21) sit under it… »
- sessions-live ~ FR-123 — « …then the session's name, else its request, with its state's dot… » → « …then the session's title (`session` BR-75), with its state's dot… »
- sessions-live ~ FR-161 — « …the start of that session's title (its name, else its request, FR-86) cut to about 40 characters… » → « …the start of that session's title (`session` BR-75) cut to about 40 characters… »
- workbench ~ FR-52 — « …its name else its request cut to one line… » → « …its title (`session` BR-75) cut to one line… »
- stats ~ FR-09 — « …request (`session` BR-10), project… » → « …title (`session` BR-75), project… »
- app ~ FR-05 — « …with its request (FR-15)… » → « …with its title (`session` BR-75; FR-15)… »
- app ~ FR-35 — « …and its request, the « Job done »…« Session introuvable » before its request… » → « …and its title (`session` BR-75) as read when it was raised, the « Job done »…« Session introuvable » before its title… »
- desktop ~ FR-06 — « …naming its state and its project, with its request;… » → « …naming its state and its project, with its title (`session` BR-75);… »
- researcher ~ BR-10 — « …the reported session's title being its name, else its request… » → « …the reported session's title being its title (`session` BR-75)… »

## Business decisions
- A name longer than 60 characters (BR-37 allows 80)? → Cut at a word with « … » like any title, whole on hover; the rename limit stays 80 (the request's 60 at most; the person's text is never lost).
- « Demande : … » under the title? → Shown whenever the current request differs from the title, no longer only for a named session (the title is no longer the latest request, which BR-10 keeps for the request line and the search).
- When does a name already carry its ticket? → When it holds « #{n} » as a word anywhere (an orchestrator's « #227 Nom… », a « Fix #227 … » alike), so that no title reads « #227 Fix #227 … ».
- Which first request? → Its launch's, else the first main run's skipping Selo Ops' own prompts (BR-10's list): an orchestrator's launch request, never an events prompt; BR-10 and BR-53 unchanged, the rename (FR-87, « Revenir à la demande » then giving back the computed title) unchanged.

## Technical defaults
- Contract → a `title` string on every session the API returns (list, detail, launched not seen), on Stats' top sessions and on the notification row and push payload, computed by one pure function of `sessions` reused by `stats`, `push` and the research launch; the handoff regenerated; web's own fallback (`name ?? request`, `mergeTitleOf`) removed, `requestText` kept for the request line.
- Ticket link in the API → BR-11 resolved as web's ticket helper does (last recorder wins, a deleted ticket links nothing, BR-13; a ticket handed on, BR-19, read in its origin project), from each project's tickets file through the tickets feature, read again only when the file changes, not on every 5 s refresh.
- Blueprint → the first blueprint its runs name, its title from the export's blueprints list; none found → next source.
- First main run → the oldest run the export keeps (shortcut: drifts if the export ever trims old runs, a launch-less session then retitled; upgrade by storing the first request then).
- Cleaning → a leading `/{name}` or `/{plugin}:{name}` token dropped, the text cut before the first ` --{option}`, the first sentence ending at `.`, `?` or `!` followed by a space, or at a line break; cut at a word within 60 characters, « … » included.

### Decided during build
- Notification contract → `request` renamed `title` in the contract and the code, the table's column keeping its name `request` (no migration; older rows read their request as their title).
- Stats' titles → read from the sessions list (`sessions.all()`), a session it does not hold titled from its current request alone, a landing's read from either form (BR-53).
- Tickets read → every base checkout of the export's tickets file, so that a ticket handed on (BR-19) is found whatever the session's project; cached on the file's mtime and size; an unreadable file links nothing.
- Blueprint lookup → among the session's project's checkouts (base and worktrees), by the run's blueprint name.
- Landing title → read from the first request, else the current one (a launch title « Land {worktree} » or the command).
- Stats' `request` fields → removed from the top sessions (web reads `title` alone), the request kept only as the fallback title's input. The servers page's launcher (`servers` FR-03) and a sheet point's source read the list's title too (BR-75), the servers' keeper reading no title; the questions prompt and an orchestrator's events keep their own `name ?? request`, prompts to agents outside the delta.
- A cut title (BR-37 allows 80 characters for a name) → on hover of the centre's title and the card's, the name whole, else the request (`requestText`), a title cut from a ticket's or a blueprint's title included; in a row's hover, the name beside the request.
- Web's title → `titleText` and `mergeTitleOf` removed, every caller reads the session's `title` (also a sheet's, a feedback's, a landing work's, a parent's label); `requestText` gives the request as it is, a landing's command included, for the request line.
- « Demande : » under the title → shown when `requestText` differs from `title` as written (the request line keeps its slash command and options, the title drops them).
- Web's search → the title, the name and the request (the landing's own « merge {worktree} » lookup dropped: the title holds it).
- Cleaning's options → only a run of the selo command's known options ending the prompt is dropped (`--worktree [name]`, `--questions v`, `--mockup [file]`, `--model m`, `--stage n`, `--single-commit`, `--no-browser`, `--fastlane`, `--blueprint`, `--until-blueprint`, `--iterate`, `--yes`), never a « --word » inside the sentence (« Ajouter une option --json à la commande today » kept whole).
- A request that is only a blueprint's path, its blueprint not found → the blueprint's name: the file's name without its date and extension (« stats »), never the path.
- A sheet point's source → its session's title read on each read of the sheet; the name stored with the point only once that session is gone (BR-75: nothing stored is the title).
- Demo's notifications → seeded with the title the list computes for their session.
- The detail's folder tab (`sessions-live` FR-123) → the session's title too, like every other caller (its `~` line added at the merge).

## Stages
1. api — `feat(session-title): api — computed session title on sessions, stats and notifications`
2. web — `feat(session-title): web — the API's title wherever a session is named`

## Tests
- api: each source winning in order; name with and without « #n », held mid-text; landing and train; linked ticket (last recorder, deleted, handed on); blueprint; launch request; first run kept after a reply (no rename); events prompt skipped; command, options, first sentence, image-only and empty requests; 60-character cut at a word; stats and notification rows carry the title.
- web: list, card, detail, chip and ticket sessions read `title`; « Demande : » shown only when it differs; projects page's live sessions and desktop notification use the title; stats row shows it.
- desktop: none (it shows what web sends).
- browser: Sessions live list, card and detail of a ticket session, a named one, a landing and a plain fastlane; reply in a session, title unchanged; Stats top sessions; Projets live sessions; notification centre; at 1440 and 390 px.

## Progress
- Dirty at start: .planning/mockups/2026-12-07-life-space.html, .planning/mockups/2026-12-10-code-context-panel.html, .planning/mockups/2026-12-10-project-workspace.html, .planning/tickets.json, .planning/todo.md
- [x] Stage 1 — api · files: api/src/features/sessions/sessions.title.ts, api/src/features/sessions/sessions.service.ts, api/src/features/sessions/sessions.schema.ts, api/src/features/tickets/tickets.service.ts, api/src/features/push/push.service.ts, api/src/features/push/push.schema.ts, api/src/features/push/push.table.ts, api/src/features/stats/stats.service.ts, api/src/features/stats/stats.schema.ts, api/src/features/questions/questions.service.ts, api/src/app.ts, api/src/seed/demo.ts, api/openapi.json, api/test/sessions/sessions.title.test.ts, api/test/sessions/sessions.title.routes.test.ts, api/test/stats/stats.routes.test.ts, api/test/push/push.routes.test.ts, api/test/questions/questions.bug-report.routes.test.ts, api/src/features/servers/servers.service.ts, api/src/features/question-sheets/question-sheets.service.ts, api/test/servers/servers.routes.test.ts, api/test/question-sheets/question-sheets.routes.test.ts
- [x] Stage 2 — web · files: web/src/api/schema.d.ts, web/src/features/sessions/ui/sessionText.ts, web/src/features/sessions/data/sessionView.ts, web/src/features/sessions/ui/SessionList.tsx, web/src/features/sessions/ui/SessionCards.tsx, web/src/features/sessions/ui/SessionDetail.tsx, web/src/features/sessions/ui/SubSessions.tsx, web/src/features/sessions/pages/SessionsLivePage.tsx, web/src/features/sessions/ui/feedback.ts, web/src/features/sessions/ui/landingWorks.ts, web/src/features/sessions/ui/newSession.ts, web/src/features/question-sheets/pages/QuestionSheetView.tsx, web/src/features/workbench/ui/TicketParts.tsx, web/src/features/stats/ui/StatsParts.tsx, web/src/features/app/ui/NotificationCenter.tsx, web/src/features/app/data/useDesktopBridge.ts, web/src/features/projects/pages/ProjectsPage.tsx, web/src/shared/lib/i18n/fr.json, web/src/features/sessions/ui/sessionText.test.ts, web/src/features/sessions/data/sessionView.test.ts, web/src/features/sessions/ui/feedback.test.ts, web/src/features/sessions/ui/landingWorks.test.ts, web/src/features/sessions/ui/newSession.test.ts, web/src/features/app/data/notificationView.test.ts, .claude/rules/web/across-features.md
- [x] Review
- [x] Browser test · re-check after the browser fixes not run (the person skipped it)
- [x] Spec merged
