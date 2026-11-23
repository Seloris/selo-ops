# Archive landed sessions

Pages: `sessions-live`, `workbench` · Domain: `session` · Components: `web`

## Spec delta
- session + BR-58 — A session is merged and can go to the archive of a merge (`sessions-live` FR-144, `workbench` FR-51) when it is a landing session (BR-47) that ended in « Job done » or « Tour terminé », or a session it lands whose landing entry is gone (`project` BR-07: landed, neither « Prêt » nor « Échec ») while that landing session ended so; only one not archived, not pinned and itself « Job done » or « Tour terminé » (BR-07) is archived, each on its own as « Archiver » archives it (`sessions-live` FR-65), so that a session still running, waiting on the person or « Arrêtée » is never archived by these buttons (`sessions-live` FR-121's cascade aside), nor the parent a release train shows under (BR-56).
- sessions-live + FR-144 — The detail of a landing session (`session` BR-47) that ended in « Job done » or « Tour terminé » shows, beside FR-105's « Merge le travail de {session} », « Archiver le merge ({n}) », {n} the sessions `session` BR-58 lets go among that landing session and every session it lands (a release train's included); a click archives them at once, no confirmation, with FR-79's toasts (« {N} sessions archivées », or « Archivées : {X} · en échec : {Y} » with the first failure's reason); with {n} at 0 it is not shown.
- workbench + FR-51 — The « File de merge » pop-up (FR-25) shows, in its head beside « Tout merger », « Archiver les sessions mergées ({n}) », {n} the project's sessions `session` BR-58 lets go, from every landing of the project; a click archives them at once, no confirmation, with `sessions-live` FR-79's toasts; with {n} at 0 it is not shown, so that the sessions of a « Tout merger » of several works leave the list in one click.
- workbench ~ FR-25 — « Above the board, while a landing session runs or an entry waits, the indicator « File de merge · {n} » ({n} the worktrees landing now and the entries waiting, a pulsing dot while a landing runs) opens … with no landing running and no entry waiting the indicator is not shown, … » → « Above the board, while a landing session runs, an entry waits or a session merged can be archived (FR-51), the indicator « File de merge · {n} » ({n} the worktrees landing now and the entries waiting, « File de merge » alone at 0, a pulsing dot while a landing runs) opens … with no landing running, no entry waiting and no session to archive the indicator is not shown, … »

## Business decisions
- Which sessions these buttons archive → only « Job done » or « Tour terminé » ones (`session` BR-07's finished runs, so no confirmation is ever owed); « Arrêtée », every wait, « Commit à valider » and work in progress stay, each session judged on its own
- A pinned session → left in the list (the pin is the person's explicit keep, which FR-22 confirms before archiving); a note does not hold one back (kept with the archive)
- Where the merge-end button lives → the landing session's detail (a landed session's plain « Archiver » already takes its landing with it, FR-121; a train's lands several works)
- « Merged » → the landed session's entry gone, its landing ended (a failed or still « Prêt » entry, as after a train stopped on a conflict, keeps its session)
- The File de merge button's scope → this project's landings, every one listed (not only the last train)

### Decided during build
- A failed archive's toast hint → the first failure's reason alone (FR-79's bulk hint says the failed ones stay picked, which holds only for the list's pick mode)
- A plain landing archived with the session it lands → its own archive, not brought back by that session's « Désarchiver » (the works are archived first, then the landings, so FR-121's cascade never races the landing's own archive)
- An older « Arrêtée » landing of a session these buttons archive → archived with it by FR-121's cascade, as its plain « Archiver » does (BR-58 says so)

## Technical defaults
- Web only, one stage: the sessions list already gives `isLanding`, `landedBy`, `landingEntry`, state, pin and archive; the existing per-session archive route and the bulk archive hook are reused, no new endpoint
- Eligibility → one pure selector shared by both buttons, computed from the list as last read (5 s), a session restarted in between being archived as the person's own « Archiver » would
- The landing's own archive → named explicitly with its landed sessions (FR-121's cascade does not reach a train under the dev agent)
- Demo → selo-ops' « stats » work and its landing (both « Job done ») already eligible; harbor-mobile's running train shows the exclusion

### Decided during build
- Where the detail's button sits → in the detail's meta line after FR-105's landing line, shown for a release train too though it has no « Merge le travail de » line (`landingOf` null)
- The Dashboard Projet's pins and archive → the sessions' `useSessionFlags` and `useArchiveSessionsMutation`, the selector `mergedSessionsOf` and the toast `mergeArchiveToastOf` imported across features, listed in web `CLAUDE.md` (one source for both buttons)
- The queue button's count and the indicator at 0 → no unit test (JSX of `LandingQueue`, the front has no component tests); the count is the tested selector's length, the rest left to the browser test

## Stages
1. web — `feat(archive-landed-sessions): web — archive a merge's sessions from its detail and from the « File de merge »`

## Tests
- web: selector keeps a done landing and its landed sessions, a train with each landed work, never its dev agent; drops archived, pinned, running, waiting, « Arrêtée », « Échec » or « Prêt » entries, a landing not ended; the detail button's count and hiding; the queue button's count, the indicator shown with only sessions to archive, « File de merge » at 0
- browser: demo, selo-ops' « stats » landing detail → « Archiver le merge (2) » archives both; selo-ops' « File de merge » button; harbor-mobile's running train offers none; 1280 and 390 px

## Progress
- [x] Stage 1 — web · files: web/CLAUDE.md, web/src/features/sessions/data/useArchiveSessionsMutation.ts, web/src/features/sessions/data/sessionView.ts, web/src/features/sessions/data/sessionView.test.ts, web/src/features/sessions/pages/SessionsLivePage.tsx, web/src/features/sessions/ui/SessionDetail.tsx, web/src/features/sessions/ui/sessionText.ts, web/src/features/sessions/ui/sessionText.test.ts, web/src/features/workbench/pages/WorkbenchModal.tsx, web/src/features/workbench/ui/WorkbenchParts.tsx, web/src/shared/lib/i18n/fr.json
- [x] Review
- [-] Browser test: not run (no browser)
- [x] Spec merged
