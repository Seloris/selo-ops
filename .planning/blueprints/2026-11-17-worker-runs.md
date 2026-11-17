# Worker runs

Pages: `sessions-live` · Domain: `worker`, `session` · Components: `api`, `web`

## Spec delta
- worker + BR-10 — Selo Ops records each worker session it starts as a run of the « Vérificateur », as soon as Claude Code gives its session id, and keeps that record for good, whatever the session's name, so that Sessions live tells the worker's runs from the other sessions (`sessions-live` FR-93).
- session ~ BR-01 — « its own data (archives, notes, names, » → « its own data (archives, notes, names, worker runs (`worker` BR-10), »
- sessions-live + FR-93 — The worker's runs (`worker` BR-10) show as one session, the newest run, wherever its state, the grouping and the filters put it, open, closed or archived; the older runs are left out of the list, of « Archivées », of the counts and of the search, and are reached from the newest run's centre (FR-94), so that the worker's past batches never pile up in the list.
- sessions-live + FR-94 — The centre of a worker run shows « Exécutions précédentes » with its count, folded at first, after « Action suivante »: every other run of the worker, newest first, each with its state's badge, its title, the day and time it was created and its age, a click opening it; left out when the worker has a single run.
- sessions-live ~ FR-31 — « and folds « Déroulé de la session » and « Écran »; the full screen folds none. » → « and folds « Déroulé de la session », « Écran » and « Exécutions précédentes »; the full screen folds « Exécutions précédentes » alone. »
- sessions-live ~ FR-17 — « those shown under their parent (FR-91) aside » → « those shown under their parent (FR-91) and the worker's older runs (FR-93) aside »

## Business decisions
- Which run is the worker's one line? → The newest run, whatever its state: « En cours » while it works (grouped by status), « Tour terminé » between batches, « Arrêtée » once a switch went off, in « Archivées » if the person archived it (the request's « dans En cours » read as an example; one rule covers every case, no special slot).
- Where is the history of the runs? → A section « Exécutions précédentes » in the centre of any worker run, each run opening as any session (the `worker` Non-goals exclude a page of workers).
- Runs started before this work? → Those still named « Worker Vérificateur » (`worker` BR-09), and the current worker, are recorded once at the migration, so that today's archived pile goes; unnamed (before BR-09) or renamed ones stay ordinary archived sessions (Selo Ops kept no other record of them).
- The proposals a hidden older run launched (`session` BR-38)? → Shown on their own, as any child whose parent does not show (`sessions-live` FR-91): no new rule.
- A worker type or a mark on the row? → No: one worker (`worker` Non-goals), its name already titles the row (`sessions-live` FR-86).

### Decided during build
- Is « Exécutions précédentes »' fold remembered as the other sections'? → Yes, folded at first in both views, then remembered as FR-31 says; a set of folds stored before keeps its choices and gains this one folded (FR-31 refined in the delta: otherwise the full screen, which folds none, would open it unfolded).

## Technical defaults
- The key → a small table of worker runs (session id, when), written by the worker's launch next to its name (`worker` BR-09), a failed save logged, never failing the launch; the migration backfills it from the session names « Worker Vérificateur » and the worker setting's current session id.
- Contract → every session carries a boolean saying it is a worker run; handoff regenerated; the web picks the newest run and the history in the session view helpers, by creation date.
- Demo → the seed holds three worker runs, two archived, so the history shows.
- Order → built after `sub-sessions` (`Spec merged`): its uncommitted web stage edits the same session view, list, detail and page files and the generated web schema, and takes FR-90 to FR-92 of `sessions-live`; build waits for those files to be committed (the shared-checkout rule).

### Decided during build
- Where does the backfill live? → In a custom migration of its own after the generated one (review: `drizzle/` generated files are never edited by hand, as `0008` did).
- Where does the runs' table live? → In the sessions feature beside the names and parents (`worker_runs`: session id, started at), the list reading it as it reads them; the worker service saves through it (the same shape as `session_parents`).
- When is a backfilled run said to start? → A named one at its name's date, the setting's current worker at the migration's time (no other date is kept for them).
- Order of the two saves at launch? → The name, then the run, each failure logged on its own (`worker run not recorded:`), neither failing the launch nor the other.
- FR-17's wording? → Its « before » re-anchored on the clause `sub-sessions` merged since (« those shown under their parent (FR-91) aside »), the older runs joining it, so the sentence keeps one « aside ».
- Where does the section sit? → Right after « Action suivante », before « Sous-sessions »; each run a line of the sub-sessions' list (badge, title, then « créée le … » before the age).
- Which lists leave the older runs out? → Every list, count and search of Sessions live; the selected session is still looked up in the whole list, so a past run opens; the projects page and the desktop bridge read the whole list unchanged (outside `sessions-live`).
- Did the build wait for `sub-sessions`? → Yes: its web stage, review fix and spec merge (d3c2632) landed before stage 1 (the web stage within the five-minute wait); the stages build on its merged code and spec.

## Stages
1. api — `feat(worker-runs): api — worker runs recorded at launch and flagged on every session`
2. web — `feat(worker-runs): web — the worker as one row, « Exécutions précédentes » in its centre`

## Tests
- api: a worker launch with a session id records the run and the sessions list flags it, others not; no session id records none; a failing save keeps the launch and the saved state; the migration's backfill flags a session named « Worker Vérificateur » and the setting's current worker; the demo seed holds three runs.
- web: Vitest on the session view: only the newest worker run is listed, wherever its state (open, closed, archived), the older ones out of « Archivées », the counts and the search; the history lists the other runs newest first; a single run shows no history.
- browser (demo): one worker row, « Archivées » without the past runs, « Exécutions précédentes » unfolds and opens a past run, whose centre lists the others; at 1280 and 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test (demo, 1280 px; 375 px not seen: the browser window would not resize)
- [ ] Spec merged
