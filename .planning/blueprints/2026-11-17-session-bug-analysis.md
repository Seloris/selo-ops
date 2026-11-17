# Session bug analysis

Pages: `sessions-live` · Domain: `bug-monitor` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-99 — « Analyser le bug », in the centre's action bar after « Note », on every session of the export but the bug monitor (`bug-monitor` BR-01), neither a session outside selo nor a launch not seen yet (FR-80), opens a small dialog « Analyser le bug », « Le moniteur de bugs lira cette session et notera ses bugs dans « Bugs ». », with one optional field « Ce qui ne va pas (facultatif) », a count « 0 / 2000 » and no more than 2000 characters typed, « Envoyer au moniteur » (also Ctrl+Entrée) and « Annuler » (also Échap); sent (`bug-monitor` BR-08), the dialog closes with the toast « Envoyée au moniteur : ses bugs apparaîtront dans « Bugs » », and a refused or failed send keeps the dialog and its text, its reason under the button; the button is disabled, its reason on hover, while « Moniteur de bugs » or « Lancer les sessions en CLI » is off (`settings` BR-05), or while the settings cannot be read (FR-60's reason).
- bug-monitor + BR-08 — On the person's « Analyser le bug » (`sessions-live` FR-99), for a session of the export other than the monitor, Selo Ops queues an analysis request (the session's id, project, folder, request and recap as read then, and the person's text, none when left empty) with the monitor's events, sent in the same prompt as they are (BR-04), whatever the session's state and as many times as the person sends it; on it the monitor analyses that session as it does an event (BR-05), the person's text as its lead, so that a bug the person saw, in a session not « Job done » or one analysed before, reaches the bug list.
- sessions-live - Non-goal: « Acting on a session: the page only copies commands, … archives, keeps a note, a name and pins; it never sends a prompt to a session that works or waits, … »
- sessions-live + Non-goal: « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61) or from an « Action suivante » (FR-66), stops a CLI session (FR-64), replies to a CLI session whose turn ended (FR-71) or launches an « Action suivante » in it (FR-66), answers the question or the permission a session's hook waits on (FR-75), sends a session to the bug monitor (FR-99), archives, keeps a note, a name and pins; it never sends a prompt to a session that works or waits, never answers a wait no hook holds (phone mode off, deadline passed), and never replies to a session open in the desktop app or a terminal, which the Claude app or Remote Control answers. »

## Business decisions
- Which sessions offer it? → Every session but the monitor itself and a launch not seen yet, archived and closed ones included, whatever their state (a bug is often seen in a session that is not « Job done », or after it was archived).
- What does the monitor do with it? → What it does for a « Job done » event (BR-05): reads the session, writes new bug entries only, the person's text as its lead; it starts no fix, which the person still sends from « Bugs » (BR-07) (the smallest change, one way to launch a fix).
- Sending the same session twice? → Allowed, each send queued (BR-05 already keeps a bug listed « ouvert » or « lancé » from being added again).
- The text? → Optional, 2000 characters at most, as a reply (FR-71) (it lands in the monitor's prompt, bounded by its 20 000 characters).
- Button or menu item? → A button of the action bar, as the request says, after « Note ».

### Decided during build
- A session outside selo: does it offer « Analyser le bug »? → No: FR-99 now says « every session of the export » (a departure from the approved delta, which said « every session ») (BR-08 queues a session of the export only; one outside selo is listed only while its process runs, so the monitor could no longer read it once queued).
- Which reason when both switches are off? → The CLI mode's first (« Active le mode CLI dans Réglages »), then « Active « Moniteur de bugs » dans Réglages » (« Moniteur de bugs » can be switched on only once the CLI mode is).

## Technical defaults
- Route → `POST /v1/sessions/:id/bug-analysis`, body `{ text?: string }`, zod-bounded at 2000 characters, trimmed, blank meaning none; 404 for a session the export does not list; 422 `is_bug_monitor`, `bug_monitor_off`, `cli_launch_off` (the codes of `POST /v1/bugs/:id/send`); 204 on success.
- Queue → a new queued kind `analysis` in the monitor's stored state, beside `fix`: the session event's fields plus `text`; the kinds told apart by the value of `kind` (today's `isFix` tests only that `kind` exists, and would take an analysis for a fix), events stored without `kind` still parsed as session events, so that a state written before still reads.
- Prompt → the monitor's rules and each events prompt gain an « Analysis requests » part, under its own heading after the fix requests, each item as an event's lines plus « Person's note »; the event of a session is built by the existing helper, as the watch builds a « Job done » one.
- Queued from the sessions feature, through the monitor's `queue…` method the bugs service already uses for fixes (one store, never overwritten by the tick).
- Web → the mutation in the sessions feature (no import from `bugs`, web `CLAUDE.md`'s cross-feature list); the switches from the settings query the page already reads; the dialog built like « Note » (FR-40), its field the shared multi-line text field.

### Decided during build
- Where are the request's checks? → In the monitor's own `analyse` (`sessions.bugmonitor.ts`), which reads the session list, checks and queues; the sessions router takes the monitor and is mounted after it (the session service is built before the monitor, which needs it: a session-service method would be a circular dependency).
- Which sessions answer 404? → Those the list does not hold as the export's: unknown, outside selo, or a launch not seen yet (`flow` « launch », as the page's FR-80 tells it) (BR-08 says « a session of the export »).
- The dialog's style? → The « Note » dialog's CSS module itself, imported by the new dialog (same recipe, no new rules).
- Where does a refused send's reason show? → Under the buttons, as an alert, the field left without error (FR-99 « under the button »).
- What do the monitor's rules say of an analysis? → One paragraph after the fix requests: analyse each like an event (steps 1 to 5), whatever its state and even analysed before, the person's note as the lead (BR-08).

## Stages
1. api — `feat(session-bug-analysis): api — a session sent to the bug monitor for analysis, with the person's text`
2. web — `feat(session-bug-analysis): web — « Analyser le bug » in the session detail`

## Tests
- api: the route queues an analysis with the session's fields and the trimmed text, none when blank; 404 unknown session; 422 for the monitor, each switch off; 400 over 2000 characters; a stored state with legacy kind-less events and fixes still parses; an analysis is never taken for a fix; the prompt lists it under « Analysis requests » with its note; the queue bound still sends a prefix.
- web: the availability helper (monitor, unseen launch, each switch off, settings unread) in a pure `.ts` test; no `.test.tsx`.
- browser: Sessions live on the demo: « Analyser le bug » on a session's detail, absent on the monitor's; the dialog, its count, Échap, a send with and without text and its toast; disabled with its reason with « Moniteur de bugs » off; at 1280 px and 390 px (the action bar wraps).

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
