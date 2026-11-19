# Launchable bugs

Pages: `workbench`, `bugs` · Domain: `bug-monitor` · Components: `web`

## Spec delta
- workbench ~ FR-01 — « …then two segments « PR · {n} » and « Idées · {n} », the one chosen kept in the address, « PR » on opening (an address naming another segment opens « PR »)… » → « …then two segments « PR · {n} » and « Idées · {n} », and in Selo Ops' own project's Dashboard Projet only (the export's project for Selo Ops' checkout, as `bugs` FR-05 finds it) a third, « Bugs · {n} » (FR-17), the one chosen kept in the address, « PR » on opening (an address naming another segment, or « Bugs » in another project's Dashboard Projet, opens « PR »)… »
- workbench + FR-17 — « Bugs » lists the bug list's « ouvert » bugs (`bug-monitor` BR-06), {n} counting them, newest first, each with its title, status and age, read again every 5 s; none says « Aucun bug ouvert », and a failed read keeps the list as last read under a message saying so, worded as `bugs` FR-07 words it.
- workbench + FR-18 — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: its facts and texts as `bugs` FR-02 shows them, and « Lancer la correction » with its toasts, its disabled reasons and its « Correction lancée … Ouvrir » line, as `bugs` FR-05 does; the detail stays on its bug once it turns « lancé », and a bug no longer in the bug list says so; « Statut » and « Supprimer » stay on the Bugs page, reached by « Ouvrir dans Bugs ».
- bugs + FR-11 — Each « ouvert » bug's row of the list offers « Lancer », which hands its fix to the dev agent without opening the detail, the same action, toasts and disabled reasons as « Lancer la correction » (FR-05), so that the person launches several fixes from the list.
- bug-monitor ~ BR-07 — « a bug's fix, from « Lancer la correction » (`bugs` FR-05, `sessions-live` FR-107), an analysis… » → « a bug's fix, from « Lancer la correction » or « Lancer » (`bugs` FR-05, FR-11, `sessions-live` FR-107, `workbench` FR-18), an analysis… »

## Business decisions
- Segment, its content (title, status, age), click to the detail, the launch button as `bugs` FR-05, the row button on Bugs → as the request says (stated by the person).
- What the Dashboard's detail holds → `bugs` FR-02's facts and texts and FR-05's button, no « Statut » nor « Supprimer », a link « Ouvrir dans Bugs » (the request asks to launch only; managing a bug stays on its page).
- A bug launched from the Dashboard → leaves the « Bugs » list once « lancé », its open detail staying on it with « Correction lancée » (the segment lists what waits for a fix; the person sees the launch took).
- Which project is Selo Ops' → the one `bugs` FR-05 hands fixes to, the export's project for Selo Ops' checkout (one rule for both screens; the bugs all belong to that checkout, `bug-monitor` BR-06).

### Decided during build
- The Dashboard's bug rows → title, status and age, without the project the Bugs page's rows show (FR-17 names those three; every bug is Selo Ops' own).
- The row's « Lancer » blocked reason → in its hover title and its accessible description (a visually hidden text the button names with `aria-describedby`), the button kept focusable with `aria-disabled` and its click doing nothing while blocked, so keyboard, touch and screen-reader users reach the reason; the detail keeps its line of text; its accessible name « Lancer la correction : {titre} » (a list of identical « Lancer » buttons is otherwise unreadable to a screen reader).

## Technical defaults
- No API stage → the bug list's read already gives Selo Ops' project id and its dev agent; the web reuses that read, the hand-off and the fix text of the Bugs page.
- The segment and its bug in the address → `?tab=bugs&bug={id}` beside `?atelier=`, as `?entry=` and `?idea=` do.
- The segment shows once the bug list is read and its Selo Ops project matches the Dashboard's (hidden while loading or on another project).
- The row's « Lancer » → a sibling of the row's button, never nested in it (a button in a button is invalid HTML); its click never selects the row.

### Decided during build
- `?bug=` → the same key as the Bugs page's, so a Dashboard Projet opened over `/bugs` by a hand-written address shares its selection; opening or closing the Dashboard Projet drops it, as `?entry=` and `?idea=` (the Dashboard opens only from Projects and Sessions live).
- `BugDetail`'s « Statut » and « Supprimer » → one optional `manage` prop; without it « Ouvrir dans Bugs » links to `/bugs?bug={id}` (one component for both screens).
- The Bugs page's toast id → a counter instead of `Date.now()` (the React purity lint flags it once the row's « Lancer » reaches render), as the Dashboard Projet's toasts do.

## Stages
1. web — `feat(launchable-bugs): web — « Bugs » segment in Selo Ops' Dashboard Projet and « Lancer » on each open bug's row`

## Tests
- web: Vitest on the pure modules — the segment resolved from the address (`bugs` kept only in Selo Ops' project, else « PR »), the open bugs and their count; no component test (web `CLAUDE.md`).
- browser: demo — Selo Ops' Dashboard shows « Bugs · {n} », another project's does not and `?tab=bugs` there opens « PR »; a bug's detail with « Lancer la correction », « Ouvrir dans Bugs »; Bugs page row « Lancer » on open bugs only, the row still opening the detail; over Projects and inline in Sessions live; 1280, 640 and 360 px. The demo records no dev agent for Selo Ops: the disabled reason is checked there, the enabled hand-off on the dev server.

## Progress
- [x] Stage 1 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
