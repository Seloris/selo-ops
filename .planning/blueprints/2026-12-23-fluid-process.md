# Fluid process: the agents and the app stop making the person wait (#314)

Pages: `sessions-live`, `workbench` · Domain: `session`, `dev-agent`, `ticket`, `project`, `desktop`, `app` · Components: `api`, `web`, `desktop`, `selo-flow`, `selo-feed`

Written from the analysis of 2026-12-20 to 2026-12-23 on `f25ee815` (0.185), before any code. It stands alone: the findings and their proof, then one stage per lot, one commit per lot, the most useful first. It is longer than one screen because the person asked for all of it in one file: a stage's agent reads « How to build », its own stage and the findings it cites.

## How it was measured

- **Usage**: 452 Claude Code transcripts (153 main sessions, 299 subagents) of selo-ops and one other project. A « work » is a fastlane or a blueprint and its build, prompt to first committed done footer: 54 works, 1,998 min of wall-clock. 43 of the 54 needed no word from the person.
- **Blockers**: 44 tickets (#271 to #314), 169 sessions, 36 landing sessions, `rebuild.log`, git, the Windows event log.
- **Prompts and plugins**: 142 wakes of 18 dev agents, 80 child launches, 421 transcripts for the plugin's rules; hooks timed 10 times each.
- **API and front**: a bench on a copy of the live data (3 projects, 277 session files, 1.4 GB of transcripts), GETs alone on the live app; a headless browser at CPU / 4, 20 Mbit/s, 40 ms for the phone, which is a simulation.
- Findings overlap: never add the minutes or the shares of two of them. « Target » is an aim, « prototyped » was measured on a throwaway patch, « estimate » was computed from past runs.

## Findings, by gain for the process

| # | Finding | Proof | Stage |
|---|---|---|---|
| 1 | A launch waits for a whole spec sheet, until the work holding it has landed. The largest wait of all. | 12 of 43 launched tickets waited over 10 min: 3,284 min in all, 2,162 without the two longest, max 561. 32 of 80 launches held, 28 on `sessions-live` (164 KB, 23 commits in 4 days), 12 on `session`. Works sent again up to 6 times. A landing that needs a resync costs 2 to 10 min. `sessions.orchestrators.ts` `holdsSheets`, `holderOf` | 2 |
| 2 | Work stops when nobody is there. | Windows slept 123 min with work under way, two browser tests and four tickets stopped; nothing keeps it awake (`desktop/`, `api/`, `plugins/` searched). A session that hit the 5-hour limit lost 127 min, 69 of them after the reset; its run in the export is `stopped`, error `rate_limit`, and nothing reads it | 3, 4 |
| 3 | Suites, targeted tests and the polling around them take 30 % of the works. | 599 of 1,998 min. The api suite takes 180 s (median, p90 205 s), exactly where Claude Code moves a command to the background: 66 commands moved, 126 polling loops. 5 full suites per blueprint, 2 per fastlane. One file sets that time: in a run timed per file, `test/seed/demo.test.ts` took 291 s of the suite's 291, its 44 tests each seeding the whole demo again (about 6.6 s); the 131 files together are 1,559 s on 16 threads | 1, 15 |
| 4 | Ten tests known to fail are read again by everyone. | 9 api and 1 selo-feed, still red on `f25ee815`; 110 messages in 42 sessions. With the long form of `TEMP`, 9 of the 10 pass (full api suite run so: 1 failure in 3,352 tests); the last is a fixture (`sessions.devagents.routes.test.ts:1337`, `409 landing_orphan`) | 1 |
| 5 | Landings that fail on their own setup. | A landing session moved into the worktree 3 times on 12-22, twice after the text-only fix of #309; #306 took 5 sessions and 47 min. The `land` tool refuses an « Échec » entry whose conflicts are solved | 5 |
| 6 | « Mergé » shown for a work not merged, and landed worktrees never cleaned. | #306 read « Mergé » 75 min early; one ticket of another project is wrong now. `tickets.service.ts:513` never looks at the base branch. 2 landed worktrees (about 525 MB each), 5 empty folders and 3 branches left. A session that only cites a ticket took over #302 and #303 | 6 |
| 7 | Two of the person's settings do nothing. | `settings.mjs` reads neither `SELO_COMMITS` nor `SELO_WORKTREE`, nor the five others of `settings` BR-32: with `SELO_COMMITS=auto` it prints `commit: ask`. Saving « Réglages » removes `SELO_MODE`, so it turns « commit alone » back into « ask ». The plugin's half exists in `4d93ae02`, left on another branch | 7 |
| 8 | The API computes the same list many times, every 5 s, on one thread. | A page sends 8 to 16 polls together, each rebuilding every session (50 to 60 ms, about 7 times) and reading the export again. A 1 ms route waits 442 to 586 ms (max 800) with a session open, about 500 on the Dashboard; 16.6 % of a core. Prototyped with 9: 127 and 85 ms, 8 % and 7 % | 8 |
| 9 | `/projects` weighs 1.16 MB every 5 s, for 3 rows. | `delta` 831 KB and `decisions` 203 KB (`projects.service.ts:95-96`); homes and planning files read again on each call (207 reads, 1,550 `stat`). Prototyped: 44 to 12 ms | 9 |
| 10 | The dev agent is woken for nothing and renewed every hour. | 142 wakes, 35.8 M tokens, 85 of which code could handle. 17 rotations, median life 56 min. A first turn costs 23 k tokens, mostly `list_children` (19.5 k characters, 73 % archived children). « Child waits »: 19 wakes, 18 with no action. A click to a started session: 58 s, 30 of them a delay | 10, 11 |
| 11 | The plugin's main rules file does not reach the agents. | `rules.md` is 40,478 bytes, over the shell's output limit: 145 agents got a preview, 234 extra turns, 27 of 89 implementers saw less than half of it. 21 % serves detached projects only | 13 |
| 12 | Agents start with everything loaded. | `general-purpose` starts at 38 k tokens, the plugin's `reviewer` at 15 k. About 6 to 8 % of the cost (estimate) | 14 |
| 13 | The last run of a work does everything in series. | Finish run: 13 to 19 min and 55 turns (medians). 24 subagents resumed over 5 min after their report paid their context again (about 3 % of the cost) | 15 |
| 14 | Rules built on facts no longer true. | « A subagent has no Agent tool »: 215 of 215 had it. « The worktree refuses `cd … &&`, loops, heredocs »: 5,278 ran, about 14 refused, all for git aimed at another checkout | 12, 15 |
| 15 | Testers without the browser extension write their own driver. | 12 of 53 testers: 14.2 min against 3.4 (medians; part of it from bigger works) | 17 |
| 16 | The phone gets the development front. | 471 requests, 20.3 MB, list after 10.7 s (simulated). Built front: 2.1 s; compressed: 1.2 MB, 1.3 s. No compression, `max-age=0` on hashed files (`shared/web.ts:15`) | 18 |
| 17 | The app stays on the old version when a lockfile changes. | 0.184's interface arrived 40 min late, a session started to install by hand. api (4.7 s) then web (8.4 s) built one after the other | 19 |
| 18 | Agents read whole sheets and long conditional rules. | One command touching sessions, launches, tickets and projects loads about 60 KB of rules (`api/CLAUDE.md`, `agents.md` 18.9 KB, `claude-cli.md` 11.3, `git.md` 10…); project rules +27 % since 12-12. 40 % of the characters read in a blueprint were read by an earlier agent of it. 8 turns before a planner's first useful read | 16, 21 |
| 19 | Small waits. | « Serveurs » and « Apps »: PowerShell on each poll, 0.6 to 0.9 s. An open conversation read again every 5 s, up to 18 MB. A reply waits up to 0.4 s more than needed. selo-feed keeps 41 project files (29 MB), 20 for folders gone | 20 |

Healthy, left as it is: one review per work (median 5 findings, 2 min, 7 % of the cost), one fresh agent per stage, the hooks (about 70 ms per shell call), questions (few), failed calls (2.7 %).

## Spec delta
- session ~ BR-28 — « … or to send a session the messages the person queued while it worked (BR-59), … » → « … or to make a session the usage limit stopped go on (BR-116), or to send a session the messages the person queued while it worked (BR-59), … »
- session ~ BR-41 — « … nor does an event that asks nothing of it: a « Tour terminé » with no question nor recap, … » → « … nor does an event that asks nothing of it: for a dev agent, a child that waits on the person (« Attend ta réponse », « Attend ta permission », « Commit à valider »), which Selo Ops shows the person itself, kept to go with the next event that wakes it unless the child moved on; a « Tour terminé » with no question nor recap, … »
- session ~ BR-42 — « … at most 2 minutes after the first one kept, and the orchestrator can be resumed (BR-28) … » → « … at most 2 minutes after the first one kept, at once when one of them is a work the person handed (`dev-agent` BR-10), and the orchestrator can be resumed (BR-28) … »
- session ~ BR-49 — « … and so can a commit whose landing was interrupted (`project` BR-17). » → « … and so can a commit whose landing was interrupted (`project` BR-17) or failed. »
- session ~ BR-60 — « … with no event waiting for it, is sent a short prompt … » → « … with no event waiting that would wake it (BR-41), is sent a short prompt … »
- session ~ BR-68 — « … the events of an orchestrator, a dev agent (BR-42) or the bug monitor, the works handed to a dev agent … » → « … the events of an orchestrator, a dev agent (BR-42) or the bug monitor, the launches held behind another work's sheets (BR-78), the works handed to a dev agent … »
- session ~ BR-78 — « A launch declares the spec sheets its work touches (page and domain sheets, by slug), whether … holds it (not archived, neither « Job done » nor « Arrêtée »), or that session's worktree still waits in « File de merge » (« Prêt » or « Échec », `project` BR-07), the new work starts nothing … and gives it back in that session's event (BR-41) once the session holds no sheet (landed, ended with nothing to land, archived, or missing two reads in a row), the orchestrator then launching it again; … so that two works never edit the same sheet in parallel while the others still run side by side. » → « A launch declares the spec sheets its work touches (page and domain sheets, by slug), a sheet whole or only a part of it (a zone of a page, an FR or a BR already there), two works meeting on a sheet when one of them names it whole, when both name the same part, or when one names a zone and the other an FR of that zone, an FR or a BR only added being no part, one the sheet has not refused, whether … holds it (not archived, neither « Job done » nor « Arrêtée », its work not waiting in « File de merge », « Prêt » or « Échec », `project` BR-07, unless the session works again on it, BR-92), the new work starts nothing … and starts it itself under that orchestrator once the session holds none of its sheets (its work registered in « File de merge », ended with nothing to land, archived, or missing two reads in a row), oldest first, one that meets another work staying held behind it with no event, one whose start is refused, or cut short and so perhaps made, given back with the reason in that session's event (BR-41), the orchestrator then launching it again, in the second case only once no session does that work, a second launch held for the same ticket, or a session started for it another way, replacing the first; it stays held as long as the quota (BR-68), « Lancer les sessions en CLI » off, its orchestrator switched off or « En pause » (`dev-agent` BR-06, BR-09) or the checkout under test (BR-113) forbids its start, and goes with an orchestrator archived or gone; … so that two works never edit the same part of a sheet at once, but for one already waiting for its merge, while the others still run side by side. »
- session ~ BR-91 — « … a step is never left backwards but by BR-92 and by a plan's review, back in « Cadrage », … » → « … a step is never left backwards but by BR-92, by a plan's review, back in « Cadrage », and by a « Mergé » read while its work's landing entry still waits, back in « Review », … »
- session + BR-115 — A launch whose command lands a work (`/selo-flow:pilot land …`) starts in the project's base checkout, whatever folder it names, so that no landing session starts in the worktree it has to remove.
- session + BR-116 — A session stopped by the account's usage limit, which Selo Ops can resume (BR-28), goes on by itself: once the window that stopped it has reset and both windows are below « Seuil de quota » (BR-68), Selo Ops resumes it with one message, once per stop, kept and cancellable until then as a queued message is (BR-59); until then it counts as at work, never as « Arrêtée », for what follows from its state (BR-04, BR-41, BR-49, BR-71, BR-78, `ticket` BR-15); a session the person stopped, archived, closed or answered meanwhile gets none, nor one whose ticket was launched again, so that a limit reached while nobody is there costs no more than the wait for its reset.
- session ~ BR-76 — « … list its children (state, question, recap, waits, whether it takes a reply), … » → « … list its open children (state, question, recap, waits, whether it takes a reply), those archived on request, page by page, … »
- dev-agent ~ BR-10 — « … goes to it as an event of its own, sent once its wait passed like its other events (BR-04), its request … » → « … goes to it as an event of its own, sent at once, with no wait for other events (`session` BR-42), its request … »
- dev-agent ~ BR-15 — « … no event waits for it (BR-04) and none is on its way, … moved to the successor, which gets, as an event of its own sent first with its other events, the old one's open children … » → « … no event that would wake it waits (BR-04) and none is on its way, … moved to the successor, which gets, in its first request, the old one's open children … »
- ticket ~ BR-27 — « … and it is the ticket's only candidate, else it waits in « Écarts à régler » (BR-30); … » → « … and it is the ticket's only candidate, a session that only cites a ticket whose work is committed or waits in « File de merge » (`project` BR-07) never attaching by itself, else it waits in « Écarts à régler » (BR-30); … »
- project ~ BR-16 — « … (a changelog fragment the landing folded counts as held when its lines are in that commit's changelog); such a worktree … » → « … (a changelog fragment the landing folded counts as held when its lines are in that commit's changelog), or, for a commit whose landing Selo Ops recorded (`session` BR-47), when the base branch received during that landing session (`session` BR-56) a commit of its subject that changes every file the work changed (its changelog fragment aside), whatever the other works landed changed in them; such a worktree … »
- project ~ BR-18 — « … with the same checks and their branches: at most every 10 minutes per project, … » → « … with the same checks and their branches, and each empty folder directly under the base checkout's `.claude/worktrees/` that git lists as no worktree, unchanged for an hour: at most every 10 minutes per project, … »
- desktop ~ BR-01 — « … may drive the app's badge, its notifications, its update and its mode, … » → « … may drive the app's badge, its notifications, its update, its mode and its keeping Windows awake (BR-07), … »
- desktop ~ BR-04 — « Whatever the mode, the app runs the project's dev front on a port reserved for it, 3901, and in « Dev » the dev API on another, 3902, both outside … so that the dev front, the address the phone reaches through `tailscale serve`, never changes with the mode nor collides with a worktree's run. » → « Whatever the mode, the app serves Selo Ops on a second port reserved for it, 3901, the built interface in « Build », the project's dev front in « Dev » with the dev API on another, 3902, both outside … so that the address the phone reaches through `tailscale serve` never changes with the mode nor collides with a worktree's run, and the phone loads the built interface. »
- desktop + BR-07 — While a session Selo Ops follows is « En cours », or waits for a quota's reset due within 5 hours, or not known yet, to go on (`session` BR-116), the app keeps Windows from going to sleep by itself, the screen still free to turn off, and lets it sleep again within a few minutes once none is; a sleep the person asks for is never prevented, so that work left alone goes on.
- desktop ~ FR-02 — « … in both, the dev front on its port (BR-04), its API the mode's; a server whose address already serves Selo Ops is reused, nothing started. » → « … in both, the phone's front on its port (BR-04), its API the mode's; a server whose address already serves Selo Ops is reused, nothing started, the phone's port then served only if that server serves it. »
- app ~ FR-22 — « While the last rebuild of the API, the interface or the desktop app on landing was skipped for an install to run or failed, … (`cd {cible} && npm ci && cd .. && node scripts/rebuild-dist.mjs`; … » → « While the last rebuild of the API, the interface or the desktop app on landing was skipped because the install of its new dependencies failed, or failed itself, … (`cd {cible} && npm install --no-save && cd .. && node scripts/rebuild-dist.mjs`; … »
- app + FR-46 — A page that cannot show gives way, under the header, to a panel in French with « Recharger la page »: « Une nouvelle version est là » when a file of the page is missing, the interface having been rebuilt since it was opened, else « Cette page ne s’affiche pas », so that the person is never left before a raw error.
- workbench ~ FR-11 — « … shown for a « Prêt » or « Merge interrompu » (`project` BR-17) entry that is not orphan … » → « … shown for a « Prêt », « Échec » or « Merge interrompu » (`project` BR-17) entry that is not orphan … »
- workbench ~ FR-25 — « … whose landing session was not launched and the « Merge interrompu » ones (`project` BR-17), oldest first, each with its worktree, its state (« Prêt », « Merge interrompu ») and its subject, … » → « … whose landing session was not launched, the « Échec » ones and the « Merge interrompu » ones (`project` BR-17), oldest first, each with its worktree, its state (« Prêt », « Échec », « Merge interrompu ») and its subject, … »
- workbench ~ FR-35 — « … each waiting entry has a checkbox, … » → « … each waiting entry has a checkbox, but an « Échec » one, which lands alone (FR-11) and which « Tout merger » leaves out, … »
- sessions-live ~ FR-239 — « … once the thread shows the event that hands it its predecessor's children or chained works (`dev-agent` BR-15), … » → « … once its launch message, or in an older conversation an event, hands it its predecessor's children or chained works (`dev-agent` BR-15), … »
- sessions-live + FR-254 — A session the usage limit stopped, waiting for its reset (`session` BR-116), reads « Quota atteint · reprise vers {heure} » on its row and in its detail, whose « Ne pas reprendre » cancels that resume at once, the session then « Arrêtée » as any other, its error reading « Limite d’utilisation atteinte ».

## Business decisions
- When a finished work lets the next one start → as soon as it is « Prêt », no longer once merged; two works on different zones of one sheet run side by side (the wait is hours, a conflict solved at the merge is 2 to 10 min).
- Work left alone → the desktop app keeps Windows awake while a session works, and a session cut by the limit goes on by itself after the reset, shown and cancellable (192 min lost in two days).
- A child's question → no longer wakes the dev agent to repeat it: the notification and the list show it, as today (18 of 19 of those wakes did nothing).
- The phone → gets the built interface in « Build », same address; a landing shows there once rebuilt, as in the window (10.7 s to about 1.3 s, simulated).
- « Merge » stays as the person set it → nothing here merges more by itself, though a finished work waits 29 min (median) for the click.

## Technical defaults

### How to build
- Commits → one per stage on `fluid-process`, never ` --single-commit`: the person's « 1 lot = 1 commit » wins over their `SELO_SINGLE_COMMIT`. The landing then squashes the branch into one commit on `main` (selo's rule); the lots stay readable in that commit's body and in this file.
- Each stage → starts by merging `refs/heads/main` (it moves about ten times a day), then its tests first, then code. It ends shippable alone: its targeted tests, then the full suite of each component it changed, run in the background and waited for by its notification, never by a `sleep` loop. Landed only once whole: the landing merges the whole delta. To land part of it earlier, the stages not built and their delta lines first move to a new blueprint.
- Order → by gain, but for what must come first: 1 (every later stage runs the suites), 11 before anything that makes restarts more frequent, 13 before 14 before 16, 14 before 15.
- Whose rules the agents follow → every spawn prompt names the main checkout's `plugins/selo-flow`, never this worktree's copy, half changed from stage 1 on.
- Stage's body → `Spec: pending (.planning/blueprints/2026-12-23-fluid-process.md)`, with the figure before and the one after.
- A target missed → said in the stage's report and in the commit with the figure reached; the stage is not blown up to reach it.
- Review → three reviewers in one message at the end, one each for `api` with `web`, the plugins with the rules, `desktop` with `scripts`: one alone would read some twenty commits.
- Plugins → never `plugin.json` nor `CHANGELOG.md` here: `plugins/selo-flow/changelog.d/fluid-process.md` (`minor`) and `plugins/selo-feed/changelog.d/fluid-process.md` (`patch`), in English, each rule removed with its reason. `manifest.mjs`, `spec-check.mjs`, `commit-hook.mjs` and `slots.mjs` stay byte-identical in both plugins. A managed block (`selo:begin`) changes in `plugins/selo-flow/templates/` and here together. With a rule change: `docs/cheatsheet.md`, `docs/manifest.md`, `README.md`, each skill's `argument-hint`.
- Changelog of the app → `.planning/changelog.d/fluid-process.md`, in French, written at the end, one line per thing the person sees (stages 2 to 6, 8 with 9, 10, 18, 19); nothing for the rest.
- Live app (3900 to 3902) → GETs only, never stopped nor restarted; its `.data/pglite` never opened, a copy only. Nothing private from a transcript in the repository, a test or a commit.
- Tests of the plugins → `claude plugin validate plugins/{plugin}`, `node --test "plugins/{plugin}/tests/*.test.mjs" "scripts/*.test.mjs"`.

### What the stages rest on
- A part of a sheet → `{sheet}#{zone}` with the zone's heading as a slug (`sessions-live#detail`), `{sheet}#{id}` (`session#BR-41`); a plain `{sheet}` still means the whole of it, so older launches keep working. Ids added by two works at once are renumbered at the landing by `spec-check --renumber`, as today.
- What a held launch keeps → its whole arguments, already stored as `launch_child {…}`: Selo Ops can start it without a model. A work chained in the agent's own words (`session` BR-71) still goes back to it.
- Keeping awake → `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)` from one thread that lives as long as the app, asked by the page's bridge beside the badge (`useDesktopBridge.ts`), as a lease of 5 min renewed on each read (`dataUpdatedAt`: the list object stays the same when nothing changed, so an effect on it alone would not run): a page that dies lets the machine sleep.
- Which limit stopped a session → the export's run error `rate_limit`; the reset time from `/usage`, never parsed from the message's text.
- The API's shared reads → for GET routes only, 1 s at most, the promise shared; any other method clears them when it starts and when it ends; loops and actions always read fresh; the duration is a dependency, 0 in the tests (with 1 s, 126 of 443 tests fail because they write a file then read at once).
- `desktop`'s glossary, which the delta's grammar does not carry → at the merge, « Build » reads « The mode where the API serves the built interface. »
- 3901 in « Build » → a second listener of the same API process, on `localhost`, rather than a second server: compression and cache headers are written once, the Vite process goes.
- Nested agents → measured as available, never tried in a real work: stage 15 starts by a trial and keeps today's shape if it fails.
- Conflicts with stage order → a stage whose « Where » moved on `main` meanwhile follows the code as it is and notes it under « Decided during build ».

### Set aside, and why
- Landings with no conflict run by the API without a session → 22 s to 6 s, for git writes by a process that its own rebuild restarts; look again after stage 5.
- A ticket's child started without the dev agent → loses its choice of lane and of sheets; stages 2 and 10 take most of the gain, measure first.
- A higher rotation limit for the dev agent → about 6 % at best, less after stage 10.
- One fresh session per event → costs the same as a wake, and loses the thread.
- A kept-warm CLI → it starts in 0.05 s.
- Fewer or lighter reviews → 7 % of the cost and they find bugs.
- A cheaper model for the testers → no proof it finds the same gaps; stage 14 only makes it a setting.
- Faster hooks, PGlite, git on the lists, React, page splitting, a longer poll → measured, small.
- « Espace disque » (1.5 to 4.8 s) → asked once per opening, holds nothing else.
- The test queue → shipped on 12-22, no data yet.
- Splitting `sessions-live.md` → finer holds and reading by zone give the gain without moving 250 ids.
- Merge « Seul quand rien n'attend » by default → the person's choice, already a setting.
- Rows lighter in `/sessions` and `/tickets` (`touchedFiles`, `history`) → about 20 %, little once compressed.

### Decided during build
- Stage 1, one wait of `quiet.mjs --wait` → 110 s, then `RUNNING` and exit 75 (a shell call lasts 120 s by default: 170 would be moved to the background, what this avoids).
- Stage 1, the stamp → for `--detach` alone, over the command, its folder and its timeout (a plain run may have an effect to repeat: a build whose ignored output was removed); a failed run is given back too, and a tree changed meanwhile is said and gives nothing back. Files git ignores do not count: `--again` after a reinstall.
- Stage 1, where detached runs are kept → `selo-quiet` in the temp folder, two days (nothing in the repository).
- Stage 1, the migrated snapshot of PGlite → not made: the 52 migrations take 66 ms of a file's opening, the rest is the engine's own start. `reset()` empties the tables in one statement instead (75 → 8 ms, before every route test).
- Stage 1, beyond the four files named → `life.vault` and `demo.testqueue`, over 60 s too, get the same (a copied repository, a split); `initRepository` gives twelve other files their empty repository.
- Stage 2, business: a ticket's session started another way → its launch still held is forgotten, as a second held one replaces the first (Selo Ops now starts it by itself, so the ticket would run twice).
- Stage 2, a session working again after « Prêt » → seen by its run: the tick keeps the run on which each landing entry (its commit) was first seen, a later run holds the sheets while it works or waits on the person, no longer at « Tour terminé », nor once it registers a new commit. Its work landed, a session left at « Tour terminé », on that run or a later one, holds none either.
- Stage 2, a part's sheet → read in the project's base checkout, a zone being a `##` heading; a part it has not, a sheet with no file included, is `400 sheet_part_unknown`; a plain sheet is never checked, since a work may create it.
- Stage 2, a launch free but held by the quota, the CLI mode or a pause → « En attente » behind nothing, « Agent en pause » when its orchestrator is off or paused, never « Attend ta réponse »: a question of the dev agent does not hold a start by Selo Ops. The board's text for it says it starts by itself (`web`, one string).
- Stage 2, a dev agent whose turn the person cut (`session` BR-102) → its held launches still start: nothing is sent to it.
- Stage 3, business: what counts as « En cours » → the open sessions of the « En cours » group, a session starting (« Démarrage… ») and a project's agent at work included; one that waits for the person lets Windows sleep.
- Stage 3, the end of the hold → the page only asks (`keep_awake`, no « stop »): the lease runs out by itself, 5 min at most after the last read with work under way, so that a gap between two works does not let go.
- Stage 3, where stage 4 adds a session waiting for its reset → `isWorkUnderWay` in `web/src/features/app/data/desktop.ts`, the only rule of what keeps Windows awake; the app knows nothing of sessions.
- Stage 3, the web hook's test → React's `useRef` and `useEffect` replaced by a few lines in the test (no DOM nor renderer among the packages, none added).
- Stage 4, business: a limit with no window at « Seuil de quota » within 6 min of the stop (a passing refusal, a limit of one model) → an ordinary « Arrêtée »: no reset is known to wait for. Until then it reads « Quota atteint · reprise à la réinitialisation ».
- Stage 4, business: a stop Selo Ops first sees over 6 min later (it was not running) → never resumed by itself, so that no old session starts again when this ships.
- Stage 4, business: « Lancer les sessions en CLI » off → « Arrêtée », as Selo Ops cannot resume it; back on, a resume already planned holds again.
- Stage 4, business: the messages the person queued before the reset → sent in the same reply, after Selo Ops' own.
- Stage 4, the resume → one minute after the reset, so that a clock a little ahead does not spend it on the same limit; one that fails to start is tried again each minute.
- Stage 4, « waits for its reset » → the list gives such a session `state: working` with `quotaWait`, so every rule that reads a state follows with no change of its own; only what reads the export itself (the ticket's stall, a landing's hold) and what writes to the session (the events' sender, the rotation) ask the helper.
- Stage 4, a reset not known yet → keeps Windows awake too, 6 min at most.
- Stage 5, business: an « Échec » work that goes through « File de test » → not in « File de merge »: its « Relancer le merge » is there (`workbench` FR-78), and a merge from elsewhere is refused before its test.
- Stage 5, a « Échec » entry whose landing session still runs → « Merge déjà lancé pour ce commit » and out of the entries waiting; that session ended, « Lancer le merge » comes back. Selo Ops' own landings still take « Prêt » entries alone.
- Stage 5, the dev agent's `land` → takes an « Échec » entry on its own, as the person's click does; several names with one are refused `landing_not_ready`.
- Stage 5, « a session whose request is a landing » → its first prompt: `/selo-flow:pilot land …`, or Selo Ops' own words around it. A landing typed later in a session opened for something else is not seen.
- Stage 5, the request read → from the transcript's first 256 KB, only on a command that moves into a worktree: no other command reads it, so nothing is kept between two.
- Stage 5, what is left alone → a subagent's moves (its folder is its own) and a session already in a worktree (it has to get out).
- Stage 6, business: a session's work is on the base branch when the last of its commits the base branch lacks is landed → the ones before it were squashed into it; a commit made straight on the base branch later does not hide a work still waiting. A worktree's session reads « Mergé » by the same answer, with no changelog entry too.
- Stage 6, business: a ticket's work counts as committed whichever of its recorded sessions committed it, a blueprint or a mockup aside → a session that only cites the ticket then waits in « Écarts à régler »; one of the same worktree still attaches by itself.
- Stage 6, a session of the base checkout → holds the landing entry of the commit it made on a worktree's branch, so that its ticket waits in « Review »; by the commit first registered (`workSha`), never a landing's resync.
- Stage 6, what stays « not landed » on doubt → a landing whose session left the export (its end unknown), two works of one subject in one landing, a landing commit that leaves one of the work's files out.
- Stage 6, git that cannot say (no repository, no base branch, none of the commits there) → today's rule for a ticket's step; a commit git no longer has is ignored beside others (what waits is held by its branch).
- Stage 6, the empty folders → Selo Ops' own pass alone, by `rmdir`, which refuses one that is not empty; one a session is open in is kept, and they are not counted in the worktrees removed.
- Stage 6, a guided review's own reading of « merged » (`offered`, `sessions.service.ts`) → left as it is, not among the callers named.
- Stage 7, business: `SELO_MERGE=auto` in a landing a session runs → no yes: printed as `merge`, while `land` stays `SELO_MODE=auto`'s, which `SELO_MERGE=ask` takes away. The root `CLAUDE.md` names three standing yeses and Selo Ops, which lands by itself under this setting, sends its own ` --yes`; `4d93ae02` made it a fourth.
- Stage 7, business: « Worktree » « Toujours » → `pilot` alone adds ` --worktree`, as in `4d93ae02`; never on `land`, from a worktree, nor on a blueprint with a stage already built in this checkout. A lane's own command, typed, stays where it runs.
- Stage 7, business: « Review fonctionnelle » and « Relecture du code » at « Toujours », « Branche cible », « Réflexion » at « Tout proposé » → no selo rule does it yet: printed under `unapplied`, named in the work's report. Their other values ask for nothing selo does not already do, or are the default.
- Stage 7, « Relecture du code » absent → `useful`, as `settings` BR-32 says (`4d93ae02` had `open`).
- Stage 7, a project's `SELO_MODE` under the person's `SELO_COMMITS` or `SELO_MERGE` (BR-33) → `settings.mjs` reads the checkout's `.claude/settings.local.json`, since the environment, already merged, no longer says which file a key came from. A session opened before a save of that file may read it one save ahead of its environment.
- Stage 7, the trap on « Merge » and `SELO_MODE` → written in `settings.mjs` and `rules.md`; `settings.service.ts` already said it.
- Stage 8, how a GET is told from a loop or an action → by its request's own context (`AsyncLocalStorage`), so that `sessions.all()` and the export's read keep their callers as they are; `GET …/tickets` asks for a fresh read in its route.
- Stage 8, the age of what is shared → 1 s from the start of its read, and the list is built from a fresh read of the export: one kept inside the other would make 2 s.
- Stage 8, « when it ends » for an action → as its answer leaves, before the client can poll again.
- Stage 8, no caller changes the shared list → checked once, the whole api suite run with it and the export frozen (3,450 tests green); not kept as a test.
- Stage 8, the bench's data → the export and the 280 sessions' transcripts copied, the projects' folders read in place; its database a fresh one with the ended sessions archived, the live one being held by the app: no landing nor launch of Selo Ops weighs in it, so its « before » (290 and 215 ms) is under the 442 to 586 of the analysis. Compare two builds of one run (`--dist` twice), never with those.
- Stage 8, what holds the bench → Node's permission model for its writes, a guard loaded first for the rest (git reading alone, no connection out, no kill). It runs outside any checkout, so the cleanup, the landings and the test queue never start; the watch, the servers' keeper, the reminders and the vault's sync do.
- Stage 9, what the list keeps of a delta → its lines counted by sign (`delta`) and every sheet the blueprint touches, header and delta (`touchedSheets`): what the figures, the filters and a sheet's open blueprints need, with no id (about 90 KB more for ids nothing in the list reads).
- Stage 9, the detail's route → `GET /v1/projects/{id}/blueprints/{name}`, the copy the list names (the base checkout's, else the first worktree's), read again every 5 s while something shows it, so that an open panel follows a blueprint being built as before.
- Stage 9, who reads it → a blueprint's panel, a sheet's panel for each open blueprint touching it, a plan's review; each says « Lecture… » or why it failed in the place of these lines, the rest of the panel staying, and keeps what it read when a later read fails.
- Stage 9, homes « once per request » → a reader of one checkout made for the call (`planning.at`), dropped with it; the texts are kept by the file's time and size, looked at on each read.
- Stage 10, a child's wait kept for a dev agent → dropped once that child is in another state or run, archived or gone, its latest one alone kept; one that gives a refused launch back (`session` BR-78) wakes as before.
- Stage 10, « at once » → every work handed to a dev agent, one handed on by another project's (`dev-agent` BR-14) included; still never while it works, waits on the person or is held by the quota.
- Stage 10, a dev agent with no predecessor → its first request ends the same way, « nothing is asked yet », since nothing is; a predecessor with no open child nor held work hands nothing over and is not told of.
- Stage 10, a hand-over event still queued by the version before → dropped, as the retired landing events: `list_children` gives the same children.
- Stage 10, `list_children` → the open children for a plain orchestrator too, `archivedCount` beside them, the archived ones 20 a page with `archivedOffset`, however old; still a GET, so that a session that read the catalogue before the update keeps its tool; `request` and `recap` cut at 300 characters, `question` and `waits` whole (they are relayed).
- Stage 10, « read `held` first » → gone from a plain orchestrator's instructions too, which are the same text; `held` itself stays, read when the person asks.
- Stage 10, `session` BR-48 → nothing to change: it reads the waits the sent prompt gave, as before.
- Stage 11, the two protocol points → both in Claude Code's documentation (`code.claude.com/docs/en/mcp`): `_meta: {"anthropic/alwaysLoad": true}` on one tool, which startup does not wait for, and a `list_changed` notification, after which it lists the tools again.
- Stage 11, the six tools → `list_children`, `launch_child`, `list_tickets`, `create_ticket`, `launch_ticket`, `list_landings`, counted over the 42 sessions that used Selo Ops' tools since 12-18: each loaded by 38 to 42 of them. `list_projects`, loaded by 39, is called by 16 where `list_landings` is by 37. A plain orchestrator gets the two of them it has.
- Stage 11, « about none » → not reached by six tools: replayed on those sessions, 109 searches become 78, 34 of the 42 also calling another tool. The whole catalogue loaded would be 20,600 characters against 7,200 at each start; left at six, as approved.
- Stage 11, a listing that fails → answered at once with the last tools read (none at first), so that a session never starts late; asked again every second for 30 s, then every 30 s until Selo Ops answers, with one notification, none when it has no tool for that session.
- Stage 11, « nothing was received » → a refused connection, or the 503 with `Retry-After` of an API whose port is bound and not started yet (`shared/listen.ts`); one connection per request, so that a restart is not taken for a call cut on its way. A POST cut on its way is not sent again: its error says it may have been done.
- Stage 12, business: a git that writes, a pipe to `tail` or `tee`, a redirection, `claude plugin validate`, a script of the project → no longer through `quiet.mjs`: run without it, they meet the session's own permissions. `git stash push`, let through before, is refused as a git that writes (its test says so now).
- Stage 12, « the manifest's commands » → those of every component, whatever the folder, `{files}` standing for any words, a chain written there taken part by part; read from the manifest of the folder `quiet.mjs` starts in. `node --test` first among node's arguments, without `-e` nor `-p`.
- Stage 12, what the shell alone could resolve (a variable, a substitution, a redirection but `2>&1`, a comment) → refused rather than guessed; the line is read as `cmd.exe` does where the command runs there. A guard against a slip, not a sandbox: a test may run anything.
- Stage 12, git's reads → sixteen subcommands and three lists (`branch --list`, `stash list`, `worktree list`), never `-c` nor an option that writes a file or starts a program; `-C` is taken, Claude Code's isolation judging the folder.
- Stage 12, the permissions → the template gets `ops.mjs guided-review` alone: `land.mjs`, `bump-version.mjs` and `plugin-version.mjs` are this repository's scripts. This repository's `.claude/settings.json` is not changed by the build: an agent does not widen its own permissions, the person adds the four entries.
- Stage 12, the changelog → the rule says the project's `CLAUDE.md` owns the language, the kinds and the headings; that file, its « overrides » wording included, is left as it is.
- Stage 12, « a subagent has no Agent tool » → untouched here, stage 15 tries it first.
- Stage 13, beyond the files named → `rules-changelog.md` apart from `rules-specs.md` (the finish run needs the entry, not how a spec is written) and `build`'s steps 9 to 13 in `skills/build/end.md`: a stage's agent reads neither.
- Stage 13, where three passages went → the `Spec:` line in `rules-commits.md`, a review's ` --model` and ` --effort` in `rules-lanes.md`, « A branch under test » in `rules-under-test.md`.
- Stage 13, the root `CLAUDE.md` and `planning.md`, with their templates → unchanged: they send to `rules.md` for the full conventions, whose table leads to `rules-specs.md`.
- Stage 13, Selo Ops' prompt for an update's conflicts → names `rules-under-test.md` and `rules-landing.md`; an installed plugin older than this one lacks the first, both being released together.
- Stage 14, no Skill tool nor PowerShell for the three agents → with both, the implementer starts at 31.3 k tokens, over `general-purpose` in the same folder (29.2 k): the skills' listing is 23,000 characters, PowerShell's description 19,700. A skill is read as its file, as `pilot`'s prompts already ask; the rules already want Bash. `SendMessage` is the orchestrator's alone, no rule asks a step for it.
- Stage 14, no MCP tool but the tester's browsers → no rule asks a step for one; limit: a build that needs a project's own MCP server has to leave that call to the lead (`docs/manifest.md` says it).
- Stage 14, « the core rules in their body » → `rules.md` word for word, less its « End of turn », for the implementer and the planner, four of its sections for the tester; a test compares them, so a change of `rules.md` is copied there.
- Stage 14, the right model in the definition → `model: opus`, the `standard` preset's, for the three new agents; `reviewer` and `runner` still carry none, their calls always naming it.
- Stage 14, `tester` → a role of the resolved manifest alone, in no preset: « Réglages » does not list it (`settings` BR-02 unchanged), `SELO_MODEL_TESTER` and `SELO_EFFORT_TESTER` are set by hand.
- Stage 14, what Selo Ops reads of `agentType` → shown as it is in the session's panel, matched only between a call and its start (the same scoped name), a browser test told by its description's « try »: nothing to change but the two agent names « Réglages » shows beside « Planifier » and « Implémenter ».
- Stage 14, the browser's tools through `ToolSearch` → tried on a stand-in server, listed as `mcp__{server}__*`: found, loaded and called, a server not listed kept away, one absent ignored. The real browser waits for the first work under the released plugin.
- Stage 15, the trial → passed on a scratch repository: an `implementer` started its own `runner` and `reviewer` in one message, waited for both, the model hook let both through, and Selo Ops' export holds each as its own run with its task and model. An agent's whole fix pass was not tried to its end: Claude Code refuses an edit under a `.claude` folder, where the scratch repository lay.
- Stage 15, who starts the review, the suites and the browser test → still the orchestrator, though a step's agent now could: an implementer waiting for them would pay its whole context again (finding 13). It starts its own `runner` for the suites it owes after its fixes.
- Stage 15, a worktree under « Un seul commit » → its one commit is made before the review, so that the base branch is merged over nothing uncommitted; the fixes and the merged delta are commits on top, and the landing's squash makes one of them all, as before. A guided review keeps its work uncommitted until the person's word: its landing alone syncs it.
- Stage 15, the suites' result → a third option of the fix pass, ` --suites {failures | none}`; without it, the pass runs them all.
- Stage 15, « over 5 min ago or more than 60 k tokens » → read by the orchestrator in what the calls return (the longest check's `duration_ms`, the agent's `subagent_tokens`); it replaces « over 300 lines of diff ».
- Stage 15, `landing.mjs finish` → squashes only once nothing is left to do; else exit 7 and the list (suites the merge made due, the delta to apply, no message). Limit: it holds no memory of a suite owed, the agent runs it before calling again, as it did by hand.
- Stage 15, the `Spec:` line of the message → checked by `finish` (absent, pending, an id its sheet has not), since the commit hook sees no `git commit` in the command; for the same reason `selo-feed` counts `finish` as the session's commit, which the landings and the tickets read.
- Stage 15, a detached project → no `finish`: two commits, two messages; its steps stay by hand.
- Stage 16, business: a blueprint names paths again, which it forbade → one line under each stage, `Open: … Follow: …`, six paths at most, asked by its review; still no signature nor code.
- Stage 16, what each stage leaves the next → a `## Handover` section at the end of the blueprint, ten lines at most, replaced by each stage and removed at the merge; `context.mjs` prints it with the stage.
- Stage 16, a zone longer than a shell shows (five of this repository's, « Detail » 55,000 characters) → `--read` gives the first words of its rules, to ask by id; several parts over the limit: those left out are named.
- Stage 16, one grammar with `touches` → `spec-check.mjs sessions-live#detail --read` reads too; the slug's function is copied from `sessions.sheets.ts`, a test compares the two.
- Stage 16, what `context.mjs` cannot see → the prompt's options: a skill's first line keeps the files they ask for, the script gives those of the role, the checkout and the settings. It is run once in the worktree, by `pilot` in the checkout the session opened in.
- Stage 16, the skills whose first line runs it → `pilot`, `blueprint`, `build`, `fastlane`, `try`, and the `reviewer` agent; `run`, `grill`, `mockup`, `review` and `setup` keep theirs, as they open no work on a stage nor a sheet.
- Stage 16, a long blueprint → a stage reads its delta, its decisions, its tests and its own stage by the lines `context.mjs` gives, never the other stages.
- Stage 16, the permission of `context.mjs` → in the settings template alone, as at stage 12: the person adds it to this repository's `.claude/settings.json`.
- Stage 17, « over its debugging port with Node's own WebSocket » → over a pipe (`--remote-debugging-pipe`), held by a keeper process between the calls: the browser quits by itself when the pipe breaks, so a keeper killed outright leaves none, and no port is open for anyone to attach to.
- Stage 17, loopback only → every other host fails to resolve in the browser (`--host-resolver-rules`, no proxy), so a redirect, an image, a script or a socket is refused alike; `localhost`, `127.0.0.1` and `[::1]` alone.
- Stage 17, beyond the commands named → `press` (a field sent by Enter), `wait`, `controls` (what can be clicked, by name) and `js`: without them a tester would still write its driver. `js` runs in the page, which reaches this machine alone.
- Stage 17, a target → what the page shows (text, label, `aria-label`), an exact name before a partial one; several matches are listed and refused, never guessed. A real click at the element's place: one that is covered or disabled is said.
- Stage 17, what is not handled → a file field, a frame's content, a shadow root; a download is refused, a dialog accepted and said.
- Stage 17, the permission of `browser.mjs` → in the settings template alone, as at stage 12: the person adds `Bash(node *scripts/browser.mjs *)` to this repository's `.claude/settings.json`.
- Stage 17, the target → a tester's whole run is not measured, the released plugin alone can show it; on this project's demo, a call of one to seven commands takes 0.8 to 2.1 s, the browser's start included.
- Stage 18, compression → `shared/compress.ts` on Node's own `zlib`, gzip at its lowest level, for an answer given whole of 1,400 bytes or more; no new package, whose install would hold back the rebuild on landing (finding 17). On every address of the API, the desktop's window and the agents' calls included, for a client that asks for it.
- Stage 18, a streamed answer → known by its headers, already sent when it ends; an attachment and the page itself (1.6 KB) go by that way too, uncompressed.
- Stage 18, the second port's name → `PHONE_PORT`, read by `config.ts`; kept out of what Selo Ops starts (`runEnvOf`, `runEnv`): inherited, it would stop the API a session runs in its worktree, the port being taken.
- Stage 18, a machine with IPv6 turned off → served on `127.0.0.1` alone, rather than no start.
- Stage 18, « checked again » → `no-cache` on all that is not in `/assets/` (the page, `sw.js`, the icons), a 304 when unchanged.
- Stage 18, « Réglages » → its text on « Mode » no longer says that the dev front answers on 3901 in both modes (`web`, one string).
- Stage 18, how it was measured → a simulation, as the finding's (CPU / 4, 20 Mbit/s, 40 ms, 400 px), on the demo's data; the time is until the sessions show, on a machine at work: 1.8 to 2.9 s where 1.3 was aimed at, the shell alone after 0.9 to 1.6 s.
- Stage 19, when an install runs → the lockfile changed since the target's last build and `node_modules` is older, or there is no `node_modules` at all (« en attente » only when it fails); packages already installed by hand are kept. A machine with no `node_modules` in `desktop/` gets them and tries the MSI at the next landing.
- Stage 19, a lockfile landed during an install → installed again before the build: the date of `node_modules` alone would take the older packages for its own.
- Stage 19, the output of two builds → each in `.claude/local/rebuild.{target}.log`, added whole to `rebuild.log` once it ends; a file, not a pipe, which a process left behind by a build would hold open.
- Stage 19, the MSI → still after api and web, alone.
- Stage 19, `--incremental` → in `api/tsconfig.build.json`, its state in `dist/`, so that a build by hand keeps the same state and a `dist` removed is written whole again; beside the tsconfig, tsc would write nothing into it.
- Stage 20, business: how long a project file's folder has been gone → counted from the first session's end that saw it gone (`gone.json` in the export); one that came back, a file written since, or a check that says nothing (a drive not there, a network path, a holding folder absent or empty) starts the week again or keeps the file.
- Stage 20, the 29 MB → not halved by selo-feed on a machine that runs Selo Ops: `project` BR-10 already deletes such a file 24 hours after its last write, at the start and once a day (`pruneDeadProjectFiles`), which the finding missed. On 12-23, 44 files, 30 MB, 29 of them for folders gone (21 MB), none written over two days ago: the API takes them first, selo-feed's week serves a machine without it.
- Stage 20, the process kept → by project, for the lists alone (« Serveurs », « Apps »), dropped when the answering ports change or one's process is not found; every action, an app's frame included, looks again and replaces what was kept, and a take-over still checks the pid right before it stops it.
- Stage 20, the pages of a conversation kept → the last 8 read, by the file's size and time, taken before the read.
- Stage 20, a hook waiting for the lock that its session's end removes → takes it again (`ops.mjs` alone, `slots.mjs` shared and unchanged); the lock folders already left stay, empty.
- Stage 21, one file per feature → `agents.md` split into `dev-agents`, `bugs`, `push`, `landings`, `cleanup`, `reviews` and `test-queue`; `claude-cli.md` gives `guided-reviews` and `settings`; `git.md` gives `prs` and `projects`; `ops-export.md` gives `conversation`; `planning-files.md` becomes `tickets` and `todos`; the quota's stop goes to `usage`.
- Stage 21, `sessions.service.ts`, which loaded six files → a short `sessions.md` that names the file holding each part, and `claude-cli.md`: an agent that changes another part there opens its file by hand.
- Stage 21, the web's files → `imports-{sessions|workbench|projects|app|pages}.md` in place of `across-features.md`, still the closed list, its names compared with the code's imports; `design.md` keeps the state colours, `design-{sessions|workbench|pages}.md` the tokens of their pages. `web/CLAUDE.md` names them.
- Stage 21, rules now false, put right → « Merge automatique » and its routes are gone (`settings` BR-35: Selo Ops lands by itself), « Nettoyer » asks `projects.onbase.ts` and removes empty folders, a « Échec » entry lands on its own.
- Stage 21, how the traps were kept → a list of patterns read from the old files, each found in the new ones, every identifier and glob checked against the code; `api/CLAUDE.md` (15.1 KB of the figure) is not among the files named and stays as it is.
- Stage 22, `--until {date}` → added beside `--since` (the check against the findings needs an end; without it, now); without `--since`, the last 3 days, as long as the analysis.
- Stage 22, the sources → the export and the transcripts for the works, first requests and wakes; Selo Ops' GET routes for the launches (the tickets' history) and the landings (`landingWorks`); « not measured » for a source that does not answer.
- Stage 22, a wake « without an action » → a wake whose turn called reading tools at most (`list_*`, `read_*`, `ToolSearch`, `Read`, `Grep`, `Glob`); a shell call counts as an action.
- Stage 22, a role → printed by its name for selo's agents and Claude Code's own, « other » for the rest: an agent's name may be private.
- Stage 22, the dev agent's « 23 k » of finding 10 → a whole first turn's cost, not a first request: no « before » on that line.
- Stage 22, checked on 2026-12-20 to 2026-12-23 01:06 → the same: launches over 10 min (12, 3,283 min, longest 561), first requests (38.1 k, 14.9 k), suites per fastlane (2), wakes (137 for 142), works (51 for 54). Apart, the likely reason not verified: launches in all, 50 for 43 (every project's tickets, relaunches included); finished to landing, 17 min for 29 (here from the done footer to the landing session's start, on merged works alone); suites and polls, 24 % for 30 (a call sent to the background counts until it returns, and a few ways of calling a runner are not recognized); suites per blueprint, 3 for 5 (two suites in one command count once); polling calls, 216 for 126 (every wait, not the loops alone); child waits, 34 for 19, 31 without an action for 18 (every wake made of waits alone, in every project); dev agents woken, 28 for 18 (every project's); landings of one work, 2 at most for 5 (the sessions Selo Ops records as landings alone).
- Review, `session` BR-116: an agent switched off (`dev-agent` BR-06, `bug-monitor` BR-12) before its reset → its wait is over for good on that run, switched on again its own prompt resumes it.
- Review, a held launch whose start Selo Ops was stopped in, or that timed out → may have started: given back to its orchestrator, which looks for its session first, never started a second time by Selo Ops.
- Review, `ticket` lists → `tickets.list` itself reads fresh, whoever calls it; `list_landings` did not.
- Review, a page open during a rebuild → reloads itself once when a chunk is missing (`vite:preloadError`), not again within a minute.
- Review, `desktop` BR-07: a reset over 15 minutes past → no longer keeps Windows awake, its resume failing or held since.
- Review, `quiet.mjs` → never the manifest's `integration_tests` (hard rule), `land`, `serve` nor `demo`; a line that starts as an allowed command but holds what sets the integration tests apart (a variable, a file, a folder) is refused.
- Review, `quiet.mjs --detach` → killed after 30 minutes, `--timeout` for another limit: a hung run was joined for ever.
- Review, a component's command → `quiet.mjs "cd {path} && {command}"` named first, a subshell second: no allowlist entry covers `(cd …)`.
- Review, `finish` → the suites its merge made due are on every stop of that call; the next call merges nothing and does not say them again.
- Review, `browser.mjs` → `open` still returns on a page that says « Lecture… »: `rules-run.md` says to `wait "{text}"`, since what a page fetches has no end the script could know.
- Review, `rebuild-dist.mjs --force` → installs only when the packages are older than the lockfile, not always.
- Review, `api-bench.mjs` → a copy left behind is removed by the next run, its process gone or a day old.
- Browser test, a chunk still missing after the one reload → `PageError` (`app` FR-46), on the shell's route and on a pathless route around the pages, so that the header stays; any other failure of a page shows there too.
- Browser test, `rate_limit` → « Limite d’utilisation atteinte » in the row and the detail; no other code is translated, no map of them exists.
- Browser test, « Ne pas reprendre » slow → the cancel itself reads the whole sessions list, then the list was read again: up to 9 s on a loaded demo, the button only greyed. It now reads « Annulation… », and the row is « Arrêtée » as soon as the cancel answers.

## Stages
1. api — `test(fluid-process): api — suites green and faster, long commands waited for without polling`
   - Finding 3, 4. Where: `api/vitest.config.ts`, `api/test/setup.ts`, the plugins' test helpers, `plugins/selo-flow/scripts/quiet.mjs`, `.claude/rules/memory.md`.
   - `TEMP` and `TMP` set to `realpathSync.native(tmpdir())` before any test, in api and both plugins; the ninth api test makes its worktree with `git worktree add`; « Known failing tests » emptied of the ten.
   - Speed: `demo.test.ts` first. The tests that only read share one seeded demo, those that write get their own, and the file is split so that its parts run side by side. Next come `sessions.launched` (139 s), `projects.testqueue.run` (121 s) and `projects.testqueue.fix` (119 s), which make real repositories for each test: split, or a repository made once and copied. Then, if still needed, the 52 migrations run once and each file opens its PGlite from that snapshot. No test dropped, no assertion weakened.
   - `quiet.mjs --detach {command}` starts it, prints an id and returns; `quiet.mjs --wait {id}` returns its result, or « still running » before 170 s. A stamp per command and tree (HEAD, diff and untracked files hashed) answers a second identical run on an unchanged tree, saying so; `--again` forces. `git push` stays refused in every form. One line of the rules says it: a full suite is detached, then waited for.
   - Before → target: 9 + 1 red → 0; api suite 180 s (291 s on the busy machine of the timed run) → under 120 s, no file over 60 s.
2. api — `feat(fluid-process): api — finer sheet holds, held launches started by Selo Ops`
   - Finding 1; `session` BR-78, `ticket` BR-15. Where: `sessions.orchestrators.ts` (`holdsSheets`, `holderOf`, `hold`, the tick's release), `launches.service.ts`, `launches.schema.ts` (`touches`), `launches.prompt.ts` step 1, `agent-tools.schema.ts`.
   - An entry « Prêt » or « Échec » no longer holds; parts of a sheet; the tick starts the held launch itself, one at a time, under the same quota and switches as any start; the same ticket's hold replaced. The prompts ask for zones and ids, the whole sheet only when the work rewrites it.
   - Traps: `heldLaunches` and « En attente » (`ticket` BR-15) must keep telling the truth while Selo Ops starts one; a session under correction after « Prêt » holds its sheets again; what forbids a start keeps the launch held, it is no refusal.
   - Tests: the twelve waits replayed as sheets and states (no ticket text), an unknown part refused, an FR against its zone, a refused start given back once, nothing started under a dev agent switched off.
   - Before → target: 12 of 43 tickets over 10 min, max 561 → none over 30 min for a hold; works sent again up to 6 times → 0.
3. desktop — `feat(fluid-process): desktop — Windows kept awake while a session works`
   - Finding 2; `desktop` BR-01, BR-07. Where: `desktop/src-tauri/src/bridge.rs`, `Cargo.toml` (`Win32_System_Power`), `web/src/features/app/data/useDesktopBridge.ts`.
   - Tests: the lease (asked, renewed, run out) as a pure function; the web hook on two identical reads. By hand, the person's: `powercfg /requests` lists the app while a session works, no longer 5 min after.
   - Before → target: 123 min asleep with work under way → 0.
4. api — `feat(fluid-process): api — a session cut by the usage limit goes on after the reset`
   - Finding 2; `session` BR-116, `sessions-live` FR-254. Where: `sessions.queue.ts` (a queued message with a time before which it waits; today only a session at work may queue), the sessions list, `web/src/features/sessions/`.
   - The message is short, in French, and says why it comes. The bridge of stage 3 counts such a session. One helper says « waits for its reset », read by each rule BR-116 names (`holdsSheets`, `isRunningSession`, the events, the chains, the ticket's stall), one test each.
   - Tests: a run stopped on `rate_limit`: nothing before the reset, one message after, never two, none after a stop, an archive or a reply of the person, none while the other window holds.
   - Before → target: 69 min lost after a reset → under 6 (the quotas are read every 5 min).
5. selo-flow — `fix(fluid-process): selo-flow — a landing never moves into its worktree, a failed one starts again`
   - Finding 5; `session` BR-49, BR-115, `workbench` FR-11. Where: `commit-hook.mjs` (both copies), `rules-landing.md`, `launches.service.ts`, `projects.land.ts` (`landing_not_ready`), the merge queue in `web/`.
   - The hook refuses, in a session whose request is a landing, `cd` or `Set-Location` into `.claude/worktrees/` outside a `( … )` subshell, and names the right form; a session that is no landing is never touched. Read the request once per session, not on each command.
   - Tests: the three shapes of 12-22, the allowed subshell, PowerShell; a landing launched with a worktree as folder starts at the root; an « Échec » entry relaunched, refused while a landing runs.
   - Before → target: sessions per landing, up to 5 → 1.
6. api — `fix(fluid-process): api — one answer to « is this work on the base branch »`
   - Finding 6; `session` BR-91, `ticket` BR-27, `project` BR-16, BR-18. Where: `tickets.service.ts:513` and `candidatesOf`, `projects.landings.ts` (`landedSessionOf`), `projects.cleanup.ts` (`isLanded`), `tickets.steps.ts` (`merged` is final).
   - One function answers from the commits: an ancestor of the base branch, else the landing recorded in `session_landings` and its commit found there since. The callers above use it. A « Mergé » recorded while the work's entry still waits goes back to « Review ». Nothing read as landed on doubt, a worktree being removed on that answer: a git failure keeps today's; a session with no commit of its own is never landed (`isLanded` says yes to a branch with none, right for the cleanup alone); `session_landings` is written at the launch, so it proves no success and holds no landing commit.
   - Tests on real repositories: a session rooted in the base checkout with commits on a worktree's branch; a train of two works sharing a file; a landing launched but failed; another work landed later under the same subject; a session just started; an empty folder one minute old kept.
   - Before → target: 1 ticket wrong now, 2 worktrees never offered → 0.
7. selo-flow — `fix(fluid-process): selo-flow — the flow settings of « Réglages » take effect`
   - Finding 7; `settings` BR-09, BR-32, BR-33, `help` FR-18 already say it. Where: `settings.mjs`, and each rule or skill naming `SELO_MODE`.
   - Port `4d93ae02` by hand onto today's files, never merge its branch (it would undo 5,639 lines): `commit`, `land`, `worktree`, `review`, `codeReview`, `target`, `reflection`, each falling back as BR-09 and BR-33 say. A value the rules cannot yet honour is printed and named in the report, not ignored in silence.
   - Trap: in Selo Ops, « Merge » never reads from `SELO_MODE`, while the plugin's `land` does: written in both places.
   - Before → target: `SELO_COMMITS=auto`, `SELO_WORKTREE=always` give `ask` and nothing → `auto` and `always`; one test per key.
8. api — `perf(fluid-process): api — one sessions list and one export read per burst of polls`
   - Finding 8; no rule changes (`session` BR-28, BR-29, BR-59, BR-64, BR-102 guard it). Where: a small memo in `api/src/shared/`, `app.ts:204` (already where a non-GET is set apart), the GET routes calling `sessions.all()`, `sessions.export.ts:521`.
   - First write `scripts/api-bench.mjs`: on a copy of the data in the OS temp folder, removed at the end, it plays a page's polls every 5 s with the server's loops beside and prints the wait of `/health` sent with them, the CPU, the weight; writes outside its folder and any process but read-only git refused.
   - Traps: no caller may modify the shared list. `GET …/tickets` also writes (it attaches sessions and saves their steps): it reads fresh, else a step could be saved with a run one second old. Tests: two GETs together build it once; a GET after a POST sees its effect; a loop never reads the memo.
   - Before → target, wait of a 1 ms route: 442 to 586 ms with a session open, about 500 on the Dashboard → under 250 (prototyped 199 and 183).
9. api — `perf(fluid-process): api — light projects list, a blueprint's detail read when it opens`
   - Finding 9; `project` BR-01, BR-15, BR-37 hold. Where: `projects.home.ts:68,100`, `projects.planning.ts:15`, `projects.service.ts:95`, then in `web/`: `projectView.ts:88`, `blueprintList.ts:85`, `ProjectPanel.tsx`, `ProjectView.tsx`, `SessionsLivePage.tsx:1423`.
   - Homes resolved once per request; a planning text kept by time and size; `delta` and `decisions` in a route of their own, the list keeping the ids and sheets its filters count.
   - Tests: a file edited between two GETs shows its new text; the panel's loading and error states.
   - Before → target: 1,163 KB and 44 to 75 ms → about 130 KB and under 20 ms; with stage 8, waits near 127 and 85 ms.
10. api — `feat(fluid-process): api — a dev agent woken only for something to do`
   - Finding 10; `session` BR-41, BR-42, BR-48, BR-60, `dev-agent` BR-10, BR-15, `sessions-live` FR-239. Where: `sessions.orchestrators.ts` (`isWakeEvent`, `EVENT_DEBOUNCE`), `sessions.devagents.ts` (`replace`), `agent-tools.service.ts`, `launches.prompt.ts`, `conversationText.ts` in `web/` (`HANDED_OVER`).
   - No wait for a work the person hands; a child's wait rides with the next event; the handover in the first request, which ends « nothing is asked yet: read nothing, answer in one line ». A first prompt holds 28,000 characters and the instructions take most of them: the handover is cut to what is left, the rest read through `list_children`. A kept event that wakes nobody stops neither the rotation nor the new address (`sessions.orchestrators.ts:718,728`).
   - Tools: `list_children` gives the open children, the archived ones on request by page, `request` and `recap` cut short; `list_landings` without `files` nor `body`; creating, editing or launching a ticket answers its id, status, title and stall. A second launch held for a ticket replaces the first (stage 2), so the rule « read `held` first » (followed 5 times in 52) leaves the prompt, with the ones stage 2 made useless.
   - A plain orchestrator keeps today's wakes: the person talks to it alone.
   - Before → target: first turn +23 k tokens → under 8 k; « child waits » wakes 19 → 0; click to session 58 s → under 30.
11. selo-flow — `fix(fluid-process): selo-flow — Selo Ops' tools survive its restarts and load at once`
   - Finding 10. Where: `selo-ops-mcp.mjs`, the catalogue in `agent-tools.schema.ts`.
   - On a refused or reset connection, retry for 30 s (a POST only when nothing was received); after a failed listing, ask again and send `notifications/tools/list_changed`; the catalogue marks the six tools every dev agent loads, relayed as `_meta: {"anthropic/alwaysLoad": true}`.
   - Tests: a server that starts late, one that dies between two calls, a POST never sent twice.
   - Before → target: 2 of 38 calls lost in one restart, 39 searches in 368 calls → 0 and about none.
12. selo-flow — `docs(fluid-process): selo-flow — stale and contradictory rules put right, missing permissions added`
   - Finding 14. Where: `rules.md:209`, `rules-worktree.md:7`, `agents/runner.md:18`, `skills/mockup`; `rules-orchestrator.md:15,23`; `.claude/settings.json` and the plugin's template.
   - Worktree commands: git never aims at another checkout, `(cd {path} && …)` is fine, `git show {base}:{path}` reads the base branch. The landing session's own rule stays: its cause is real. The explorer returns facts, the orchestrator sizes the lane.
   - Changelog language and headings: the rule says who owns them instead of being overridden by `CLAUDE.md`. Permissions: `ops.mjs guided-review`, `land.mjs`, `bump-version.mjs`, `plugin-version.mjs`. `quiet.mjs`, allowed for any command, accepts the manifest's `build`, `test`, `lint`, `prepare` and `handoff`, with a file, a filter or more options after them, node tests and read-only git, and refuses the rest.
   - Tests: `rules.test.mjs` moves with its sentences; `quiet.mjs` takes a narrowed test and a lint on named files, and refuses an unlisted command.
13. selo-flow — `refactor(fluid-process): selo-flow — rules.md split by role, each file read whole`
   - Finding 11. Where: `reference/rules.md` → the core, `rules-lanes.md`, `rules-specs.md`, `rules-commits.md`, `rules-detached.md`; « A branch under test » out of `rules-landing.md`; each skill's first lines.
   - A move, not a rewrite: list every bold label and code span before and after, the two lists equal but for what the commit names.
   - Tests: no reference file nor `SKILL.md` over 25,000 characters; every file a skill names exists.
   - Before → target: rules read by a stage's agent 17.8 k tokens → about 10 k, finish 21.7 k → about 14 k, previews in place of rules → 0.
14. selo-flow — `feat(fluid-process): selo-flow — implementer, planner and tester agents of their own`
   - Finding 12. Where: `plugins/selo-flow/agents/`, `agent-model.mjs` (`AGENT_ROLES`), `rules-orchestrator.md:37`, `rules-run.md:26`, `settings.mjs` and `manifest.mjs` (a `tester` role, by default the implementer's model).
   - Short tool lists, the core rules in their body, descriptions under 150 characters. The tester keeps the browser tools through `ToolSearch`: check it first; a mockup keeps `general-purpose`. `agent-model.mjs` accepts a call with no model when the agent's definition already has the right one. Check what Selo Ops reads from `agentType`.
   - Before → target: first request 38 k tokens → under 22 k, one spawn of each measured.
15. selo-flow — `feat(fluid-process): selo-flow — a shorter end of work, its suites beside the review`
   - Finding 3, 13, 14. Where: `rules-orchestrator.md:41,45,54`, `rules-run.md`, `skills/build`, `skills/fastlane`, `landing.mjs`.
   - A trial first: an implementer that starts its own `runner` on a scratch repository; waited for, allowed by the hook, shown on the right run. If it fails, only what follows is done.
   - The base branch merged, then suites, review and browser test started in one message; afterwards only the suites of the components changed. `landing.mjs finish` does the delta's check, the squash, the registration and prints the result; a `conflict` or `missing` line stays the agent's. A fix run is a fresh agent given the findings and files when the last one ended over 5 min ago or holds more than 60 k tokens.
   - One review per work and one agent per stage stay.
   - Before → target: finish run 13 to 19 min → under 10; full suites per blueprint 5 → 2.
16. selo-flow — `feat(fluid-process): selo-flow — one command opens a role's context, sheets read by zone`
   - Finding 18. Where: a new `scripts/context.mjs`, `spec-check.mjs` (both copies), `rules-blueprint.md`, the skills' first lines.
   - `context.mjs {role} [{blueprint | sheet…}]`, read-only, one screen: the settings, the checkout, the components, the first open line of Progress, the next ids, the dirty files, the rule files this role reads here. `spec-check {sheet} --read {zone | ids}` prints that part alone. A blueprint's stage names the files to open and the pattern to follow; each stage leaves its successor ten lines at most.
   - Tests: one case per variant (base, worktree, detached, branch under test); a zone and ids read from this repository's sheets.
   - Before → target: turns before the first useful read, planner 8, orchestrator 6 → 3; characters read twice in a work 40 % → under 25 %.
17. selo-flow — `feat(fluid-process): selo-flow — a headless browser for tests without the extension`
   - Finding 15. Where: a new `scripts/browser.mjs`, `rules-run.md`, `skills/try`.
   - Edge or Chrome over its debugging port with Node's own WebSocket, no dependency: open, click, type, read text, measure, screenshot, width, theme, the console's errors; loopback addresses only, a profile of its own in the temp folder, closed at the end whatever happens. The tester checks the extension once, then uses this.
   - Tests: against a small local page; no process left after a crash.
   - Before → target: 14.2 min without the extension → under 6; drivers written by testers → 0.
18. desktop — `feat(fluid-process): desktop — the phone gets the built interface, compressed and cached`
   - Finding 16; `desktop` BR-04, FR-02, `app` FR-14, FR-29. Where: `process.rs` (`launches_of`), `api/src/server.ts` and `config.ts` (a second port, unset outside the app), `api/src/shared/web.ts`, `docs/phone-access.md`.
   - JSON and text compressed at a low level, a streamed answer never; a file served from `/assets/` immutable for a year, `index.html` always checked again, a missing asset a 404 (today `index.html` answers it, which a phone would keep a year); the port listened on for both `127.0.0.1` and `[::1]`. A 3901 already taken fails with FR-08's reason.
   - Tests: Rust's launch list per mode; allowed names on both ports; `index.html` never immutable; a missing asset; a 304 with compression on. By hand, the person's: one load on the phone after the app's update.
   - Before → target: 20.3 MB and 10.7 s → about 1.2 MB and 1.3 s, simulated.
19. tooling — `tools(fluid-process): tooling — rebuild installs what a lockfile changed, builds side by side`
   - Finding 17; `app` FR-22. Where: `scripts/rebuild-dist.mjs:84-107`, `.claude/rules/rebuild-on-landing.md`.
   - `npm install --no-save` in the component when its lockfile changed (it works with the app open; `npm ci` does not), « en attente » only when it fails; api and web built at the same time, the parent alone writing the state and the log; `--incremental` for the api's types.
   - Tests: in `rebuild-dist.test.mjs`, an install that fails, two builds of which one fails, a landing arriving meanwhile.
   - Before → target: 40 min of old interface → 0; 13 s → about 9.
20. api — `perf(fluid-process): api — small waits removed, leftover export files deleted`
   - Finding 19; `server` BR-05, `session` BR-27, BR-29 hold. Where: `servers.system.ts:52`, `sessions.conversation.ts:377`, `sessions.service.ts` (`REPLY_STOP_POLL`), `plugins/selo-feed/scripts/ops.mjs`.
   - The name of a port's process kept while the same ports answer, 30 s at most, always read again before « Reprendre dans Selo Ops »; a conversation whose file has not changed not read again; a stopped process checked every 100 ms, the last 500 ms wait kept (without it, a resume makes a copy); selo-feed deletes the project file of a folder gone for a week and its session's lock at its end.
   - Before → target: « Serveurs » 0.8 s → under 0.15 from the second poll; an unchanged conversation 19 to 33 ms → under 2; 29 MB → about half.
21. docs — `docs(fluid-process): docs — per-feature rules cut to what the code does not say`
   - Finding 18. Where: `.claude/rules/api/*.md`, `.claude/rules/web/*.md`, `memory.md`.
   - Keep the traps, the reasons and the entry points; drop what a reader sees in the code; short lines in place of page-long bullets; one file per feature with narrow `paths:` (`agents.md` covers seven); the dictation entry moves next to its code. Each trap of the old text found in the new one: list them first.
   - Before → target: 60 KB for one command across sessions, launches, tickets and projects → under 25 KB.
22. tooling — `tools(fluid-process): tooling — the process measured again`
   - `scripts/flow-measure.mjs [--since {date}]`, read-only, figures alone, never a prompt's text, a name nor a path: launched to started, finished to landed, sessions per landing, share of suites and polls, suites per work, first request per role, dev agent's wakes with and without an action. Its « before » column is this file's.
   - Run once on the days before this work to check it against the findings, then by the person after ten works.

## Tests
- api: per stage above, real temporary repositories for git, fakes for Claude Code, web push and the quotas; no external system.
- web: stages 4, 5 and 9 (the row and its « Ne pas reprendre », the « Échec » entry's button, the blueprint panel read apart).
- desktop: `cargo test`; no installer run by an agent.
- selo-flow, selo-feed, scripts: `node --test` as above, both `claude plugin validate`.
- browser, on the demo at 1440, 900 and 400 px, light and dark: a session stopped by the quota and its cancel; a merge queue with « Échec » relaunched; a held ticket « En attente » that starts alone; « Projets » and a blueprint's panel; a conversation still following its session.
- by hand, the person's, after the landing: Windows' sleep (stage 3), the phone (stage 18).

## Progress
- [x] Stage 1 — api, selo-flow, selo-feed: suites
- [x] Stage 2 — api: sheet holds
- [x] Stage 3 — desktop, web: kept awake
- [x] Stage 4 — api, web: after the quota
- [x] Stage 5 — selo-flow, api, web: landings
- [x] Stage 6 — api: on the base branch
- [x] Stage 7 — selo-flow: settings
- [x] Stage 8 — api: shared reads
- [x] Stage 9 — api, web: projects list
- [x] Stage 10 — api: dev agent
- [x] Stage 11 — selo-flow, api: tools proxy
- [x] Stage 12 — selo-flow: stale rules
- [x] Stage 13 — selo-flow: rules split
- [x] Stage 14 — selo-flow: agents
- [x] Stage 15 — selo-flow: end of work
- [x] Stage 16 — selo-flow, selo-feed: context
- [x] Stage 17 — selo-flow: headless browser
- [x] Stage 18 — desktop, api: phone
- [x] Stage 19 — tooling: rebuild
- [x] Stage 20 — api, selo-feed: small waits
- [x] Stage 21 — docs: per-feature rules
- [x] Stage 22 — tooling: measure
- [x] Review
- [x] Browser test
- [x] Spec merged
