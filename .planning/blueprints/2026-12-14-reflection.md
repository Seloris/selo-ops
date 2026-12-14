# The reflection: after the merge, only when something got in the way

Pages: `sessions-live` · Domain: `reflection` (new) · Components: `selo-flow`, `api`, `web`

Ticket #259, part 5 of 5. Needs `project-settings` (`SELO_REFLECTION`), `review-loop` (corrections and line comments) and `branch-track` (the « Réflexion » step, a work landed on its target).

## Spec delta
- reflection + BR-01 — A work gets one reflection once it is on its target branch, only when it met a blocking point (a question and how long it waited, a permission, a stop or an error, corrections or line comments asked in its review, a review finding left open, a conflict at its merge) and its project's « Réflexion » is not « Non » (`settings` BR-22); with none, no reflection runs and nothing is written, the track's « Réflexion » reading « Réflexion : rien » (`session` BR-85).
- reflection + BR-02 — Selo Ops sends the reflection, with the blocking points it knows, to the session that holds the work's target branch once the work is on it: the landing session after its merge, or the work's own session for a work committed straight on that branch; the session adds what it saw (red suites, a command run again, a call a hook refused) and nothing it did not.
- reflection + BR-03 — A reflection writes one sheet under `.planning/retros/`, what was meant, what happened, why they differ, what to keep and what to improve, each lesson with its evidence, its one destination and its status, committed with what it did alone, so that a blocking point that comes back shows in the history.
- reflection + BR-04 — Under « Notes seule, le reste proposé », a lesson that is only a note (the team memory, the technical debt, a known failing test) is written by the reflection itself, removing a stale memory entry when the file passes about 50; under « Tout proposé », those too are proposed; a lesson that changes what an agent does (a `CLAUDE.md`, a rule, a setting, a skill of the plugin) is always proposed.
- reflection + BR-05 — A proposal waits for the person's « Oui » or « Non », as a research's (`researcher` BR-04, BR-05: its session « À valider », « à traiter »): « Oui » on a change of the project hands it to the project's dev agent (`dev-agent` BR-10), on a change of the plugin creates a « Dev » ticket in Selo Ops' own project (`ticket` BR-02), its fiche the proposal's text; a proposal the same as one still waiting from another work of the project is grouped with it (« Vu aussi sur {travail} »); it notifies the centre only, never by push, Windows nor sound.
- sessions-live + FR-198 — Once its reflection ran, a session's « Ce qui est attendu » shows « Réflexion » with « {n} blocages relevés »: « Ce qui a freiné » (each blocking point and its cause), « Fait seule » (what it wrote alone, already committed), and « À valider · {n} », each proposal with « Oui », « Non » and « Voir le changement » (the lines it would change).
- sessions-live + FR-199 — A project block's « {n} terminées sans toi aujourd'hui » (FR-196) adds « {n} amélioration à valider » while reflection proposals of the project wait.

## Mockup
[Section 6 « La réflexion », plates « Le résultat de la réflexion » and the phone's « La réflexion »](../mockups/2026-12-13-review-expected.html#reflexion)

## Business decisions
- When → alone, right after the merge, only for a work that met a blocking point (mockup 5a); a proposed retro that waited for someone failed twice.
- Which session → the one that holds the target branch once landed (the landing session), since the work's own worktree and branch are removed by its landing: the mockup's « dans la même session » read as « the session of the merge »; a work committed straight on its branch reflects in its own session.
- What it may do alone → per « Réflexion » (mockup 4a): notes alone under « Notes seule », everything proposed under « Tout proposé »; never a rule, a `CLAUDE.md` or a skill alone.
- Where lessons live → one sheet per reflection under `.planning/retros/`, Kookiz's After Action Review format, written whatever the setting (it changes no agent), and each change where agents already read (mockup 6a).
- A « Oui » on the plugin → a ticket in selo-ops, built by the same loop.

## Technical defaults
- Plugin → a new skill `reflect` (`/selo-flow:reflect {worktree} {blocking points}`), reading `settings.mjs` `reflection`, its reply ending in a fixed proposals shape as a research's (`researcher` BR-03), committing its sheet and notes with `--only` on the target branch (`docs(retro): {work}`, `Spec: none (retro)`); `.planning/retros/` added to the planning tree of `rules.md` and the `setup` templates; fragment `minor`.
- API → the blocking points gathered from what Selo Ops already keeps (waits, permissions, stops, review corrections and comments, landing conflicts); the reflection sent as a reply once the landing session ends, or the work's own session's run ends « Terminé »; proposals stored and settled as a research's, with a `plugin` kind.
- Measuring the loop (blocking points per work in Stats) → not in this work (mockup section 11).

## Stages
1. selo-flow — `feat(reflection): selo-flow — reflect skill, retro sheet, notes alone or proposed per setting`
2. api — `feat(reflection): api — reflection sent after the merge, blocking points, proposals settled`
3. web — `feat(reflection): web — Réflexion panel, proposals, project's improvements to validate`

## Tests
- selo-flow: the proposals shape parsed by a test helper where the plugin has one; `rules.test.mjs` for the new skill's listing (argument-hint, cheatsheet).
- api: no blocking point → nothing sent; « Non » → nothing sent; each blocking point gathered; sent to the landing session, or to a base-branch work's own session; proposals: project → dev agent hand-off, plugin → ticket in Selo Ops' project, grouping with a waiting twin, centre-only notification.
- web: panel view helpers (counts, groups).
- browser: a session's « Réflexion » panel at 1280 and 360 px, a proposal accepted and refused.

## Progress
- [ ] Stage 1 — selo-flow
- [ ] Stage 2 — api
- [ ] Stage 3 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
