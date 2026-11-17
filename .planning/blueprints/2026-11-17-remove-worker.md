# Remove worker

Pages: `sessions-live` · Domain: `worker`, `session`, `settings`, `app` · Components: `api`, `web`

## Spec delta
- worker - BR-01 — « A worker is a CLI session (`session` BR-25) Selo Ops keeps open for one purpose, … »
- worker - BR-02 — « The Vérificateur runs while … »
- worker - BR-03 — « An event is a session of any project, other than the worker's own, … »
- worker - BR-04 — « For each event the worker reads the session's transcript and export file, read-only, … »
- worker - BR-05 — « With proposals, the worker asks … »
- worker - BR-06 — « The question reaches Selo Ops only while the phone mode is on and until its delay … »
- worker - BR-07 — « Once a batch is handled … »
- worker - BR-08 — « The worker keeps a proposal log in Selo Ops' own data, … »
- worker - BR-09 — « Selo Ops names each worker session it starts … »
- worker - BR-10 — « Selo Ops records each worker session it starts as a run of the … »
- worker - Non-goal: « A page of workers, or a second worker: one worker, shown among the sessions, until a second one is needed. »
- worker - Non-goal: « Fixes to the projects Selo Ops watches: the worker proposes fixes to Selo Ops only. »
- settings ~ BR-05 — « « Lancer les sessions en CLI », « Worker de vérification » (`worker` BR-02), the phone mode … the first two off by default, kept in its own data » → « « Lancer les sessions en CLI », the phone mode … the first off by default, kept in its own data »
- app ~ FR-13 — « Remote Control activé », then the switch … disabled while the first is off (`settings` BR-05, `worker` BR-02), both saved with the others » → « Remote Control activé », saved with the others »
- session ~ BR-01 — « names, worker runs (`worker` BR-10), parent links, … registered devices, the worker's session, events and proposal log) lives apart » → « names, parent links, … registered devices) lives apart »
- session ~ BR-08 — « nothing is archived on its own but the worker's handled session (`worker` BR-07) and a child session done (BR-40). » → « nothing is archived on its own but a child session done (BR-40). »
- session ~ BR-24 — « (`sessions-live` FR-66) or for a worker, its own session and the sub-sessions the person chose (`worker` BR-02, BR-05), or for an orchestrator » → « (`sessions-live` FR-66), or for an orchestrator »
- session ~ BR-36 — « its name when Selo Ops gives it one (`worker` BR-09), and nothing the export gives » → « its name when it has one (BR-37), and nothing the export gives »
- session ~ BR-37 — « the one the person gives it or the one Selo Ops gives its worker (`worker` BR-09), plain text » → « the one the person gives it, plain text »
- session ~ BR-38 — « because that session, an orchestrator (BR-39) or the worker (`worker` BR-05), named itself » → « because that session or an orchestrator (BR-39) named itself »
- session ~ BR-40 — « (an orchestrator's or the worker's, BR-38) » → « (an orchestrator's, BR-38) »
- sessions-live ~ FR-17 — « those shown under their parent (FR-91) and the worker's older runs (FR-93) aside » → « those shown under their parent (FR-91) aside »
- sessions-live ~ FR-31 — « and folds « Déroulé de la session », « Écran » and « Exécutions précédentes »; the full screen folds « Exécutions précédentes » alone. » → « and folds « Déroulé de la session » and « Écran »; the full screen folds none. »
- sessions-live - FR-93 — « The worker's runs (`worker` BR-10) show as one session, the newest run, … »
- sessions-live - FR-94 — « The centre of a worker run shows … »

## Business decisions
- The `worker` sheet? → Deleted at the merge once its lines apply: no rule left, no file cites it (« retirer complètement »).
- Past worker sessions? → Kept as ordinary sessions, their name « Worker Vérificateur », archives and sub-session links too: they come back one by one in « Archivées », where the person clears or unarchives them (no data of the person is destroyed).
- A worker session open when this lands? → An ordinary CLI session: the person stops or archives it (no code for a one-time case).
- Its proposal log (`.claude/local/worker-proposals.md`)? → Left on disk, read by nothing (a git-ignored local file; Selo Ops deletes no file of the person's).

## Technical defaults
- Removed → the workers feature and its tests, the `workerCheck` setting (contract field and its PATCH key: an old client's key is refused by the strict body), `isWorkerRun` on every session, the worker runs table and repository, the sessions' `transcriptOf`, `projects.projectIdOf`, the push tick's worker id (its followed closed sessions stay: they feed `session` BR-40), the demo's worker runs (its three sessions stay, unflagged); the worker paragraph of `api/CLAUDE.md`; handoff and web schema regenerated.
- Kept → `config.worker.apiUrl` moved to the config's top level as `apiUrl` (the orchestrator's launch call uses it, `session` BR-39); `REPO_ROOT` (rebuild state); the launch's parent field; service workers, the « worker request » wait, the desktop component.
- Migrations → a generated one drops the worker runs table, then a custom SQL one deletes the `app_settings` rows `worker` and `workerCheck` (generated files never edited by hand); numbers are the next free ones at build (0017 is taken).
- Web → `withoutOlderWorkerRuns`, `pastWorkerRuns` and the « Exécutions précédentes » section removed; the stored folds' version bumped so a stored set drops the section's key; the settings switch and its three strings removed.
- Order → the web stage waits for `local-dictation`'s web stage (uncommitted edits on `SettingsDialog`, `settingsForm`, `fr.json`, `schema.d.ts`), as the shared-checkout rule says; the api stage does not.

### Decided during build
- The tests' `WORKER_API_URL` constant? → Renamed `API_URL`, `createApp`'s `apiUrl` (the orchestrator's tests read it).
- The migrations' numbers? → `0018_drop_worker_runs` (generated) and `0019_drop_worker_settings` (custom SQL), tested by replaying 0019 over seeded rows.
- `launchCallOf`, written for the worker and the orchestrator? → Kept, the orchestrator's alone now, no longer exported; its comment no longer cites the worker.
- A folds set stored at 3 or 4? → Kept, the past runs' key dropped (the person's folds survive the bump to 5).

## Stages
1. api — `feat(remove-worker): api — the Vérificateur worker, its switch and its runs gone`
2. web — `feat(remove-worker): web — no worker switch, no « Exécutions précédentes »`

## Tests
- api: the worker tests deleted; settings GET has no `workerCheck`, a PATCH with it is 400; sessions carry no `isWorkerRun`; the watch tick still archives a done child (`session` BR-40); after migrating, no `worker_runs` table and no `worker` or `workerCheck` row; the demo seed's tests without worker runs.
- web: Vitest without the worker-run cases; `settingsForm` without the switch; the folds' defaults (FR-31) without « Exécutions précédentes ».
- browser (demo): « Réglages › Lancement » shows « Lancer les sessions en CLI » alone; the three « Worker Vérificateur » sessions listed as ordinary ones (two in « Archivées »), no « Exécutions précédentes » in their centre; 1280 and 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test (scenarios at desktop width; the browser window would not shrink to 375 px)
- [x] Spec merged
