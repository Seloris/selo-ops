# Bug monitor count

An iteration on the landed « Bugs » page (`bugs` FR-01..03, `bug-monitor` BR-07).

Pages: `bugs`, `sessions-live` · Domain: `bug-monitor`, `session`, `app` · Components: `api`, `web`

## Spec delta
- bugs ~ FR-01 — « an entry that cannot be read is left out, an empty or missing list says « Aucun bug noté par le moniteur », » → « an entry that cannot be read is left out and named above the list in « {n} fichier(s) de bug illisible(s) ignoré(s) : {fichiers} » (`bug-monitor` BR-09), an empty or missing list says « Aucun bug noté par le moniteur », a folder that cannot be read says « Liste des bugs illisible : le dossier {dossier} est inaccessible. » with « Réessayer », »
- bugs ~ FR-02 — « the session it was found in as a link that opens that session in Sessions live, » → « the session it was found in as a link that opens that session in Sessions live, its id beside it with a copy button and the toast of a copy, so that the monitor or a fix can be pointed at that session's data, »
- bugs ~ FR-03 — « disabled with its reason while the bug has no project, or « Moniteur de bugs » or « Lancer les sessions en CLI » is off » → « disabled with its reason while « Moniteur de bugs » or « Lancer les sessions en CLI » is off »
- bugs + FR-04 — Above the list, « Rechercher un bug… » filters on the id, title, description and evidence, and the status filters « Ouverts » (chosen on opening), « Lancés », « Corrigés », « Écartés » and « Tous » each carry their count, on one line that scrolls below 1100 px; with none for the search, « Aucun bug ne correspond à « {recherche} ». » and « Tout afficher », with none for a status filter alone, « Aucun bug pour ce filtre. ».
- bugs + FR-05 — The detail of an « ouvert » bug also offers « Lancer la correction », which opens the « Nouvelle session » window (`sessions-live` FR-44) in Selo Ops' own project, on « Confier à l'agent », its request filled with the bug's fix prompt; once that session starts (`sessions-live` FR-62) the bug turns « lancé » and keeps it (`bug-monitor` BR-09), its detail then reading « Correction lancée il y a {durée} dans {session} » with « Ouvrir », which opens that session in Sessions live; disabled with `sessions-live` FR-60's reasons, or « Projet Selo Ops introuvable dans l'export » on hover while the export holds no project for Selo Ops' checkout.
- bugs + FR-06 — « Statut : {statut} » opens a menu « ouvert », « lancé », « corrigé », « écarté », the current one dimmed, and the one chosen becomes the bug's status (`bug-monitor` BR-09), reopening included; a failed write keeps the status with its error.
- bugs - Non-goal: « Setting a bug « corrigé » or « écarté », editing or deleting it, or sending a « lancé » bug again: the page reads the list and sends fixes only. »
- bugs + Non-goal: « Editing or deleting a bug, or filtering by project: the page sets a bug's status and launches or sends its fix only. »
- sessions-live + FR-100 — The bug monitor's session (`bug-monitor` BR-01, FR-98) shows on its compact row, its wide row, its card and the head of its detail a neutral chip, the bug icon in the bugs' hue and the count of open bugs, « {n} bug(s) ouvert(s) · {m} noté(s) en tout » on hover, none at 0; a click opens « Bugs » (`bugs` FR-01).
- app ~ FR-03 — « « Stats », « Bugs » and « Debug », then … « Bugs » the bugs page (`bugs` FR-01), and « Debug » is dimmed, marked « Bientôt » and leads nowhere until its page exists. » → « « Stats » and « Bugs », then … « Bugs » the bugs page (`bugs` FR-01). »
- app + FR-23 — The « Bugs » tab shows the count of open bugs (`bugs` FR-01) in a small badge, none at 0, read again every 5 s.
- bug-monitor ~ BR-05 — « adds one entry to the bug list (BR-06) per bug it finds: a defect the session met and left unfixed, or a failure of selo or Selo Ops while it ran » → « adds one entry to the bug list (BR-06), its title, description and evidence in French, per bug of Selo Ops or selo it finds: a defect of Selo Ops the session met and left unfixed, or a failure of selo or Selo Ops while it ran, never a defect of another project »
- bug-monitor ~ BR-06 — « « lancé » once the person sends it to the monitor, BR-07; « corrigé » and « écarté » set later by the person), its project (the project of the export, `project` BR-01, where its fix belongs, none when it is none of them), the session it was found in, » → « « lancé » once the person sends it to the monitor, BR-07, or once its fix session starts, BR-09; any of the four set later by the person, BR-09), the id of the session it was found in, so that the monitor and a fix can read that session's data again, that session's project (`project` BR-01, none when it is none of them) for information only, its fix belonging to Selo Ops' checkout, »
- bug-monitor ~ BR-07 — « for an « ouvert » bug with a project, Selo Ops sets the bug « lancé » with its date of last change and queues a fix request (the bug's id) with the monitor's events, sent in the same prompt as they are (BR-04); on it the monitor reads that bug from the list and starts one child session through Selo Ops' launch, itself named as the parent (`session` BR-38): `/selo-flow:pilot` with the bug's fix prompt, asked to reproduce the bug before fixing it, `--worktree --autonomous`, in auto mode, in the bug's project checkout, » → « for an « ouvert » bug, Selo Ops sets the bug « lancé » with its date of last change and queues a fix request (the bug's id) with the monitor's events, sent in the same prompt as they are (BR-04); on it the monitor reads that bug from the list and starts one child session through Selo Ops' launch, itself named as the parent (`session` BR-38): `/selo-flow:pilot` with the bug's fix prompt and the id of the session it was found in, asked to read that session's data and reproduce the bug before fixing it, `--worktree --autonomous`, in auto mode, in Selo Ops' checkout, »
- bug-monitor + BR-09 — Selo Ops reads every file of the bug list on each refresh, skipping and naming a file that is not a well-formed entry; besides BR-07, it rewrites a bug's file only on the person's act (« Statut », or « lancé » once the fix session started from « Lancer la correction » runs), and only its status and date of last change, keeping that fix session in its own data, so that the monitor's writes and the person's never touch the same field.
- session ~ BR-01 — « and the `.planning` files of the projects the export lists (`project` BR-01); it never writes to any of them but the phone mode (BR-32) and the answers to the waits (BR-33), in the export's folder, and its own data … the bug monitor and its events not sent yet (`bug-monitor` BR-04), session links, » → « the `.planning` files of the projects the export lists (`project` BR-01), and the bug list (`bug-monitor` BR-09); it never writes to any of them but the phone mode (BR-32) and the answers to the waits (BR-33), in the export's folder, and a bug's status (`bug-monitor` BR-07, BR-09), and its own data … the bug monitor and its events not sent yet (`bug-monitor` BR-04), the fix session launched for a bug (`bug-monitor` BR-09), session links, »

## Mockup
[The count on the monitor's session, the « Bugs » tab and page, its states, phone](../mockups/2026-11-17-bug-monitor-count.html)

## Business decisions
- Fixing a bug → both: « Envoyer au moniteur » (landed) and « Lancer la correction » through the « Nouvelle session » window in Selo Ops' checkout, « lancé » once started, its session kept (person).
- Whose bugs? → Selo Ops' and selo's only: the monitor's rules narrowed, in French; the session's project for information, no project filter, every fix in Selo Ops' checkout (person).
- « Debug » → removed from the app; « Bugs » stays after « Stats » (person).
- Statuses → « Statut » sets any of the four by hand, reopening included, lifting the landed Non-goal; Selo Ops rewrites only `status` and `updatedAt` (person).
- Where it was found → the bug's `sessionId` (already in the landed file) shown copyable on the detail, and passed to the fix so it reads that session's data (person).

## Technical defaults
- Session id → the landed `sessionId` field reused, no schema change to the file; the monitor prompt says to fill it with the analysed session's id and gives it to the fix child session.
- Api → `GET /v1/bugs` adds `skippedFiles` and returns 503 on a folder that exists but cannot be read (missing stays empty); `PATCH /v1/bugs/{id}` sets the status (read, set `status` and `updatedAt`, temp file then rename); the launch takes an optional `bugId` that, on success, sets « lancé » and records `{bugId: sessionId}` in an `app_settings` entry (no migration), returned on the bug as `fixSessionId`; the send's `bug_no_project` refusal dropped; handoff regenerated.
- Selo Ops' own project → the export's project whose root is the checkout the API runs from (`bug-monitor` BR-01).
- Monitor prompt → French title, description and evidence; the Selo Ops / selo scope; `project` now the session's project, for information; `sessionId` the analysed session's id, also written into `fixPrompt` so both fix paths get it; the child launch in Selo Ops' own project and folder, not the bug's `project.folder`.
- Web → the landed bugs query shared by the tab's badge and the monitor's chip; `--hue-bugs` (stone) in the theme, a bug icon in `icons.tsx`; the window opened with its project, card and request given, the fix prompt's leading `/selo-flow:pilot` dropped (the window adds it).
- Merge → the `bug-monitor` intro's « It has no page of its own » rewritten to name the « Bugs » page.
- Demo → the landed seed gains one bug per status and a malformed file.

### Decided during build
- How the web knows the monitor's session → the session's `isBugMonitor`, landed on main with bug-monitor-session (its FR-98 taken there, this chip renumbered FR-99, then FR-100 once session-bug-analysis took FR-99 and BR-08 on main, its bug-list rule renumbered BR-09); no field of its own on `GET /v1/bugs`.
- A launch with a `bugId` in another project than Selo Ops' own → `422 bug_fix_elsewhere`, no session started, so that every fix runs in Selo Ops' checkout.
- The fix session kept → dropped once the person sets the bug's status by hand or sends it to the monitor, so that the detail never names an older session; a status the person set during the launch is kept (« lancé » only over « ouvert »).
- Web → the chip a span `role="link"` inside the row's button (the « Bugs » tab's badge is the keyboard's way); « Aucun bug pour ce filtre. » for an empty status filter with no search; the window prefilled with Selo Ops' project, « Confier à l'agent » and the fix prompt; the « Debug » tab's dimmed-tab code of `NavTabs` removed with it.
- Demo → main's monitor session kept (« bug-monitor »), this work's own dropped.
- How the « Nouvelle session » window gets Selo Ops' project → `seloOpsProject` (`id`, `folder`) on `GET /v1/bugs`, null when the export lists none (« Projet Selo Ops introuvable dans l'export »).
- What is kept of the fix session → `{sessionId, title, launchedAt}`, served on the bug as `fixSession` (not a bare `fixSessionId`), so the detail names and dates it without reading the sessions (« il y a {durée} » counts from `launchedAt`).
- A launch with a `bugId` → the bug checked in the list and « ouvert » before the launcher runs (404, 409 `bug_not_open`: no session started); a start Claude Code names no session id for still sets « lancé », with no fix session kept; a record failing after the start is logged, the session kept, as the launch's other records.
- The unreadable folder → `503 bugs_unreadable`, the folder as the problem's detail, the page wording it.
- Demo → the demo monitor's root moved to its `selo-ops` project, so that Selo Ops' own project is found there.

## Stages
1. api — `feat(bug-monitor-count): api — skipped bug files, a bug's status set by hand, its fix launched from Selo Ops`
2. web — `feat(bug-monitor-count): web — bug filters, status and fix launch, the count on the tab and the monitor's session`

## Tests
- api: a malformed file skipped and named, an unreadable folder 503, a missing one empty; status write changes only `status` and `updatedAt`, unknown id or status refused; a launch with a bug id sets « lancé » and keeps the session, a failed one leaves it; a send without a project accepted; the monitor prompt holds the French rule, the scope, the session id handed to the fix, the fix launched in Selo Ops' checkout; demo seed.
- web: Vitest on the search, filters and counts, the badge and chip hidden at 0, the fix prompt's prefix dropped.
- browser (demo): « Debug » gone, tab badge, filters and search, the session id copied, « Statut » to « corrigé » and back to « ouvert », « Lancer la correction » opening the window filled, the chip on the monitor's session opening « Bugs »; 1280 and 360 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
