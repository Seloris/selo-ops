# Build pending

Pages: none · Domain: `app` · Components: `api`, `web`

## Spec delta
- app + FR-22 — While the last rebuild of the API, the interface or the desktop app on landing was skipped for an install to run or failed, every page shows under the header, in amber, « Build {cible} en attente depuis {heure} » (skipped) or « Build {cible} en échec depuis {heure} » (failed) per target ({heure} the time alone today, the day and the time before), with the one command to copy that unblocks it, run from the root (`cd {cible} && npm ci && cd .. && node scripts/rebuild-dist.mjs`; for a failure, `node scripts/rebuild-dist.mjs` and the log « Journal : .claude/local/rebuild.log »), its « Copier » turning to « Copiée » for 2 s, or « Copie refusée » when the browser refuses, read again every 5 s, gone once that target builds, and hidden with the header while a page hides it (`sessions-live` FR-58), so that a stale interface served by the desktop app does not go unnoticed.
- app + Non-goal: « Running the install or the rebuild from Selo Ops: the banner names the command, the person runs it. »

## Business decisions
- Where is it signalled → a banner of the shell, under the header of every page, so in the desktop window too, no tray or Windows notification (the window shows the same pages; a Rust change and an MSI rebuild for the same fact is not worth it)
- What counts → a target (api, web, desktop) whose last rebuild was skipped for an install or failed; it clears once that target builds; no dismiss (the stale build is the problem, hiding it does not fix it)
- What it says → the target, since when, and the one command that unblocks it (`npm ci` alone triggers nothing until the next commit, so the rebuild is named too)
- Today's stale state → needs one manual unblock: the banner lives in the web build it reports, so it shows from the first web build that holds it

## Technical defaults
- Where the state lives → the rebuild script writes, per blocked target, its reason (install or failed), since when and the commit into its existing `.claude/local/rebuild-state.json`, and drops the entry when the target builds (one file, already per target)
- Why `npm ci` never unblocked web → the skip compares `package-lock.json` with the last built commit, which never moves while skipped; the install now counts as current when `node_modules/.package-lock.json` is at least as recent as `package-lock.json` (root cause, else the banner names a fix that does nothing)
- The script is root tooling, outside any component → changed in the api stage, the one that reads its file
- How the API reads it → a small read-only route, not the public `/health`; the file's path from config (default: the checkout the API runs from) so route tests point it at a temp file; a missing or unreadable file reads as nothing pending (a half-written file never errors)
- The demo → no state file, no banner
- A missing `web/dist` → out of scope: the desktop start already reports it (`desktop` FR-08)

### Decided during build
- How the blocked targets sit in the state file → under a `pending` key beside the built commits, `{reason, since, commit}` per target; `since` kept while the reason stays the same, reset when it changes (install → failed is a new problem); the file written to a temp file then renamed (the loop still reads the built commits as before; the API never reads it half-written)
- A pending target whose folder no longer differs from its built commit → its entry dropped (its build matches the code again)
- The route → `GET /v1/builds/pending`, `{ pending: [{ target, reason, since }] }` in the order api, web, desktop, an entry of another shape skipped (the commit stays in the file, nothing on the page reads it)
- The banner and a hidden header (`sessions-live` FR-58) → the banner sits in the header's measured block and hides with it (a page that fills the screen keeps its room; the banner is back with the header)
- The command → one line to copy, run from the root (`cd {target} && npm ci && cd .. && node scripts/rebuild-dist.mjs`, or the rebuild alone for a failure), « Copier » turning to « Copiée » for 2 s (« Copie refusée » when the browser refuses); « depuis » the time alone today, the day before it otherwise
- The delta's FR-22 completed with what the build chose for the banner (the time format, the one command, the copy states, hidden with the header) (the review: otherwise the merged spec says less than the code)
- The file's path → `REBUILD_STATE_FILE`, else this checkout's `.claude/local/rebuild-state.json`; the demo reads one only when `REBUILD_STATE_FILE` is set (the browser test needs a banner without touching the real file the desktop app reads)

## Stages
1. api — `feat(build-pending): api — rebuild-dist records skipped and failed builds, the API serves them`
2. web — `feat(build-pending): web — the pending-build banner under the header`

## Tests
- api: route tests: no file → nothing pending; a skipped web → its target, reason and since; a failed target; unreadable JSON → nothing pending. Script: no test harness at the root; checked by one `--run` on this checkout (the web entry written, then dropped once built)
- web: none (no component tests, web `CLAUDE.md`); a pure formatter of the banner text, if one is written, gets its `*.test.ts`
- browser: a state file with web skipped → the banner on Live and Projets with its command, at 1280 and 375 px; the file cleared → gone within 5 s

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
