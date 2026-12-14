# The reflection: after the merge, only when something got in the way

Pages: `sessions-live` · Domain: `reflection` (new) · Components: `selo-flow`, `api`, `web`

Ticket #259, part 5 of 5. Needs `project-settings` (`SELO_REFLECTION`), `review-loop` (corrections and line comments) and `branch-track` (the « Réflexion » step, a work landed on its target). Draft in the worktree `review-expected`: no squash, no landing registration, never pushed.

## Spec delta
- reflection + BR-01 — A work gets one reflection once it is on its target branch, only when it met a blocking point (a question and how long it waited, a permission, a stop or an error, corrections or line comments asked in its review, a review finding left open, a conflict at its merge) and its project's « Réflexion » is not « Non » (`settings` BR-27); with none, no reflection runs and nothing is written, the track's « Réflexion » reading « Réflexion : rien » (`session` BR-89).
- reflection + BR-02 — Selo Ops sends the reflection, with the blocking points it knows, to the work's own session once the work is on its target, its worktree and branch kept while that session lives; the session adds what it saw itself (red suites, a command run again, a call a hook refused) and nothing it did not; what it writes reaches the target as a landing of its own with `Review: none`, landed as any entry (`settings` BR-30), or straight for a work committed on its branch; Selo Ops removes no worktree whose reflection is still due.
- reflection + BR-03 — A reflection writes one sheet under `.planning/retros/`, what was meant, what happened, why they differ, what to keep and what to improve, each lesson with its evidence, its one destination and its status, committed with what it did alone, so that a blocking point that comes back shows in the history.
- reflection + BR-04 — Under « Notes seule », a lesson that is only a note (the team memory, the technical debt, a known failing test) is written by the reflection itself, removing a stale memory entry when the file passes about 50; under « Tout proposé », those too are proposed; a lesson that changes what an agent does (a `CLAUDE.md`, a rule, a setting, a skill of the plugin) is always proposed.
- reflection + BR-05 — A proposal waits for the person's « Oui » or « Non », as a research's (`researcher` BR-04, BR-05: its session « À valider », « à traiter »): « Oui » on a change of the project hands it to the project's dev agent (`dev-agent` BR-10), on a change of the plugin creates a « Dev » ticket in Selo Ops' own project (`ticket` BR-02), its fiche the proposal's text; a proposal the same as one still waiting from another work of the project is grouped with it (« Vu aussi sur {travail} »); it notifies the centre only, never by push, Windows nor sound.
- sessions-live + FR-212 — Once its reflection ran, a session's « Ce qui est attendu » shows « Réflexion » with « {n} blocages relevés »: « Ce qui a freiné » (each blocking point and its cause), « Fait seule » (what it wrote alone, already committed), and « À valider · {n} », each proposal with « Oui », « Non » and « Voir le changement » (the lines it would change).
- sessions-live + FR-213 — A project block's « {n} terminées sans toi aujourd'hui » (FR-210) adds « {n} amélioration à valider » while reflection proposals of the project wait.

## Mockup
[Section 6 « La réflexion », plates « Le résultat de la réflexion » and the phone's « La réflexion »](../mockups/2026-12-13-review-expected.html#reflexion)

## Business decisions
- When → alone, right after the merge, only for a work that met a blocking point (mockup 5a); a proposed retro that waited for someone failed twice.
- Which session → the work's own one, as the mockup says (it alone saw its red suites, retries and hook refusals: the export keeps none of them); its landing keeps its worktree while it lives, and its sheet and notes land as a small entry of their own, with no review, so « Fait seule » is committed but reaches the target through the merge queue.
- What it may do alone → per « Réflexion » (mockup 4a): notes alone under « Notes seule », everything proposed under « Tout proposé »; never a rule, a `CLAUDE.md` or a skill alone.
- Where lessons live → one sheet per reflection under `.planning/retros/`, Kookiz's After Action Review format, written whatever the setting (it changes no agent), and each change where agents already read (mockup 6a).
- A « Oui » on the plugin → a ticket in selo-ops, built by the same loop.

## Technical defaults
- Plugin → a new skill `reflect` (`/selo-flow:reflect {worktree} {blocking points}`), reading `settings.mjs` `reflection`, its reply ending in a fixed proposals shape as a research's (`researcher` BR-03), committing its sheet and notes on the work's branch synced with its target (`docs(retro): {work}`, `Spec: none (retro)`), then squashed and registered with `landing.mjs add` and `Review: none`; `.planning/retros/` added to the planning tree of `rules.md` and the `setup` templates; fragment `plugins/selo-flow/changelog.d/reflection.md` (`minor`).
- API → the blocking points gathered from what Selo Ops already keeps (waits, permissions, stops, review corrections and comments, landing conflicts); the reflection sent as a reply to the work's session once its entry landed (`landing.mjs` keeps a live session's worktree: `kept: live session`); the worktree cleanup (`project` BR-18) skips it until its reflection ran; proposals stored and settled as a research's, with a `plugin` kind.
- Measuring the loop (blocking points per work in Stats) → not in this work (mockup section 11).

### Decided during build
- Citations written before the earlier builds of #259 → fixed to the merged specs: `settings` BR-22 → BR-27 (« Réflexion » among the nine flow settings), BR-25 → BR-30 (an entry landed by Selo Ops), `session` BR-85 → BR-89 (the track), `sessions-live` FR-196 → FR-210 (« terminées sans toi »); `+` ids FR-198, FR-199 → FR-212, FR-213 (spec-check's next, sessions-live runs to FR-211); `SELO_REFLECTION` values are `notes | propose | off` (settings.mjs).
- Skill's argument → `/selo-flow:reflect {work} {blocking points}`, `{work}` the worktree's name, or the work's name on `baseBranch` (the branch decides the variant, as every skill).
- The reply's shape → one fenced block ```` ```reflection ```` with one JSON object `{work, retro, commit, blockers: [{what, cause}], done: [{destination: memory|failing-test|debt, file, text}], proposals: [{scope: project|plugin, file, title, text, change}]}`, as a research's `research-answer` (the precedent Selo Ops already parses); texts in `language.chat`.
- Proposals-shape test → the plugin has no parser (Selo Ops parses, stage 2): `rules.test.mjs` parses the skill's example block and pins its keys, so the contract cannot drift silently.
- Retro sheet → `.planning/retros/{YYYY-MM-DD}-{work}.md`, Kookiz's retro format (Meant, Happened, Why they differ, Keep, Improve table with Status `written | proposed`, one section per lesson with Evidence, Change and the diff); the date as the blueprints'.
- Landing of the retro → branch synced by `git merge refs/heads/{target}` (the work landed squashed), one `docs(retro): {work}` commit squashed onto the target, `landing.mjs add --review "none — …"` with no blueprint nor changelog (docs: no app entry); `landing.mjs` already keeps a live session's worktree (`kept: live session`), nothing to change there.
- Setup templates → only `templates/rules/planning.md`'s tree gets `retros/`; no retro template file (setup copies none for it: the format lives in the skill); the template `CLAUDE.md` names no `reflect` (the person never types it).
- API store → one `app_settings` row `reflections` (records by the session that developed the work, one change at a time as `reviews`), no table nor migration; a record per work blocks a second send, so the retro's own landing never asks a reflection of the reflection.
- Works followed → those a landing session merged (`landingWorks` `merged`, the session that developed it); the very first tick records what merged before as `before`, never sent (no flood of reflections at the update). Shortcut: a work committed straight on its branch (no landing) gets none yet; the plugin's `reflect` handles it when sent by hand.
- Blocking points gathered → from the export at the merge: each `awaiting-answer` trail entry and how long it waited (its question when the run asked one), a stop (with its error) or an error, a stop Selo Ops made itself (a landing's, a reply's) left out, each corrections pass (a `pilot` run whose request is `fix {points and line comments} --review …`, cut at the export's 200 characters) and each plan revision (`blueprint revise`); seen live on the tick: a permission wait, a landing work in `conflict` (both gone once over). Not gathered: a review finding left open (Selo Ops keeps none; the session adds what it saw); runs and trail entries the export dropped.
- Send → a reply through `sessions.reply` once the session's `replyBlock` is null (CLI mode on, idle, its folder there) and the quota guard does not hold, not awaited, retried a minute after a failure; a session archived or gone gives the reflection up (`failed`, its worktree freed).
- Reply read → the next ended run's last ```` ```reflection ```` block, zod non-strict (unknown keys dropped), texts and arrays capped, the block 100 KB at most, every `file` relative with no `..`; anything else shows no reflection (`failed`), never a throw.
- Contract → `GET /v1/sessions` adds `reflections` (state `none | running | done`, blocking points and proposals waiting counted, the list's project id for FR-213) and `GET /v1/sessions/{id}/reflection` the panel, as the question sheets; `Session`, `WorkTrack` and `trackOf` untouched: the web derives « Réflexion » from the summaries (stage 3).
- Twins → same project, scope, file and title (case and spaces ignored), served as `alsoSeenOn` (the other works' titles); a « Oui » or « Non » settles the waiting twins with it, one hand-off.
- Centre notification → `push.note`, a row in the centre with the existing state `to-validate` (« Proposition à valider »), never a push: no new notification state for the web to learn.
- Track's « Réflexion » (web) → from the list's summary once merged: none or no summary « Réflexion : rien », done and muted, « Mergé dans » staying current (as the mockup draws it); `running` « Réflexion » current, « Mergé » done; `done` « Réflexion · {n} blocages » current in the done colour; before the merge, a summary is ignored.
- Row's line (web, FR-209) → a merged work's « Mergé dans {branche} » ends « · Réflexion en cours » or « · {n} blocages relevés », in place of why no review was asked; no « Réflexion » state tag on the row (the session's state stays its own).
- Panel's place (web) → the dock's own kind « Réflexion » (bulb icon, « {n} blocages relevés », the next action's hue as the mockup's dock), after what the session waits on and before « Action suivante », « Répondre » folded to its line; its proposals waiting first, then the settled ones with « Acceptée » (« · ticket #{n} ») or « Refusée »; « Voir le changement » unfolds the change in `DiffTable`; every model text rendered as text.
- FR-213 (web) → the project block's quiet line shows « {n} amélioration(s) à valider » even with no work « terminée sans toi » that day (the line then without « Voir »).
- Workbench's ticket track → left without the reflection (no summary passed): « Réflexion : rien » there once merged.
- Worktree kept → a landing's stop of its worktree's idle sessions skips a work whose reflection will be due (a blocking point gathered or seen, « Réflexion » not « Non », none sent yet), so that `landing.mjs` keeps its worktree (`kept: live session`); a `due` or `sent` work's folder joins the cleanup's `liveFolders` (skip `live_session`), no new skip reason.

## Stages
1. selo-flow — `feat(reflection): selo-flow — reflect skill, retro sheet, notes alone or proposed per setting`
2. api — `feat(reflection): api — reflection sent after the merge, blocking points, proposals settled`
3. web — `feat(reflection): web — Réflexion panel, proposals, project's improvements to validate`

## Tests
- selo-flow: the proposals shape parsed by a test helper where the plugin has one; `rules.test.mjs` for the new skill's listing (argument-hint, cheatsheet).
- api: no blocking point → nothing sent; « Non » → nothing sent; each blocking point gathered; sent to the work's own session once its entry landed, its worktree kept from the cleanup until then; proposals: project → dev agent hand-off, plugin → ticket in Selo Ops' project, grouping with a waiting twin, centre-only notification.
- web: panel view helpers (counts, groups).
- browser: a session's « Réflexion » panel at 1280 and 360 px, a proposal accepted and refused.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — api
- [x] Stage 3 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
