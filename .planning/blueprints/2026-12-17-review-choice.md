# A project's review choice: « Fonctionnel » or « Fonctionnel + dev », the nine flow settings in « Avancé »

Pages: `projects`, `sessions-live`, `workbench`, `help` · Domain: `settings`, `project`, `session`, `dev-agent`, `app` · Components: `api`, `web`

Ticket #259, lot 4 of 4, on top of lots 1 to 3 (`ticket-session-sync`, `ticket-session-flow`, `ticket-review`), built on this worktree, not landed. Ports `project-settings` (branch `worktree-review-expected`, its blueprint `2026-12-14-project-settings.md`, its api and web commits 8374ee91..5fe9c7c7; its decisions hold unless below says otherwise), its four presets replaced by one choice. Out of scope: the plugin (`## Plugin side`), plugin-move, « Réflexion »'s work (its row is stored only).

## Spec delta
- settings + BR-32 — A project's flow settings are nine keys of the `env` block, each a value or « Hérité » (BR-08): « Questions en route » `SELO_QUESTIONS` (BR-02's values), « Commits » `SELO_COMMITS` (« Seuls » `auto` · « Je valide » `ask`), « Un seul commit » `SELO_SINGLE_COMMIT` (« Oui » `on` · « Non » `off`), « Worktree » `SELO_WORKTREE` (« Toujours » `always` · « Jamais » `never`), « Review fonctionnelle » `SELO_REVIEW` (« Si utile » `useful` · « Toujours » `always`), « Relecture du code » `SELO_CODE_REVIEW` (« Non » `no` · « Possible sans bloquer » `open` · « Si utile » `useful` · « Toujours » `always`), « Merge » `SELO_MERGE` (« Seul quand rien n'attend » `auto` · « Je le lance » `ask`), « Branche cible » `SELO_TARGET` (a branch name; absent: the base branch of `selo.yaml`) and « Réflexion » `SELO_REFLECTION` (« Notes seule » `notes` · « Tout proposé » `propose` · « Non » `off`); set nowhere, each takes its default: « Toutes », « Je valide », « Non », « Jamais », « Si utile », « Si utile », « Je le lance », the base branch, « Notes seule », an unknown value reading as its default.
- settings + BR-33 — While a file holds no `SELO_COMMITS`, its own `SELO_MODE` still reads for it at that file's level, before the project's file is laid over the user file (« Manuel »: « Je valide »; « Supervisé » and « Auto »: « Seuls »); « Merge » never reads « Seul quand rien n'attend » from `SELO_MODE`: while the project's file holds no `SELO_MERGE`, its own `SELO_MODE`, whatever its value, reads « Je le lance » at its level, over the user file's `SELO_MERGE` (a user file's `SELO_MODE` stands for no « Merge »), save a project whose former « Merge automatique » is on in Selo Ops' data, read as « Seul quand rien n'attend » while neither file holds `SELO_MERGE`; the first save of a file writes the values they stood for and removes its `SELO_MODE` (the project's save also clearing its former « Merge automatique »), so that no choice is lost.
- settings + BR-34 — « Revue », a project's one choice, is read from its effective « Relecture du code », never stored: « Fonctionnel » for « Non », « Fonctionnel + dev » for « Si utile », else « Personnalisé »; choosing one writes that key alone in the project's file at once; under « Fonctionnel » a work touching the database, the rights or the data always waits for its review (`session` BR-93, `project` BR-20) and shows the person no code; under « Fonctionnel + dev » its code review holds it only when the change is risky, its code a click away otherwise, holding nothing.
- settings + BR-35 — While a project's « Merge » is « Seul quand rien n'attend » by an explicit `SELO_MERGE` (BR-33: the project's file, else the user file's while the project's file holds no `SELO_MODE`) or by its former « Merge automatique » (BR-33), never by a `SELO_MODE` alone nor while a file that could decide it cannot be read, Selo Ops itself starts the landing of each « Prêt » entry of the project not held (`project` BR-07, BR-20), oldest first, one landing at a time, as « Merger » does (`workbench` FR-11), whatever session made the work.
- settings ~ BR-02 — « `SELO_MODE`, the approvals (« Manuel » `manual`, the default: … « Auto » `auto`: neither asks), and » → « the flow settings of BR-32 but « Branche cible », and »
- settings ~ BR-08 — « A project's own selo settings are `SELO_MODE` and `SELO_QUESTIONS` in the `env` block » → « A project's own selo settings are the nine flow settings of BR-32 in the `env` block »
- settings ~ BR-08 — « (the key absent, any other value read as such) » → « (the key absent; any other value reads as the setting's default, as the selo plugin reads it, BR-32) »
- settings ~ BR-08 — « an explicit « Manuel » or « Toutes » is written » → « an explicit default is written »
- settings ~ BR-03 — « off (`SELO_ROUTING`, `SELO_SINGLE_COMMIT`), « Manuel » or « Toutes » leaves `env` » → « off (`SELO_ROUTING`, `SELO_SINGLE_COMMIT`) or a flow setting's default (BR-32) leaves `env` »
- settings ~ BR-09 — « While the user file holds no `SELO_MODE`, `SELO_LAND=auto` reads as « Auto », else `SELO_COMMIT=auto` as « Supervisé », else « Manuel »; » → « While the user file holds neither `SELO_COMMITS` nor `SELO_MODE`, `SELO_LAND=auto` or `SELO_COMMIT=auto` reads as « Commits » « Seuls », else as its default (« Merge » never reads from them, BR-33); »
- settings ~ BR-09 — « removes `SELO_COMMIT`, `SELO_PILOT` and `SELO_LAND` and writes the mode and questions they stood for when not the default » → « removes `SELO_COMMIT`, `SELO_PILOT`, `SELO_LAND` and `SELO_MODE` and writes the questions and « Commits » they stood for when not the default (BR-33) »
- settings - BR-21 — « « Merge automatique » is a setting of Selo Ops itself for each project, … on, the project's dev agent lands its « Prêt » entries by itself (`dev-agent` BR-17). »
- settings - Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but `SELO_MODE` and `SELO_QUESTIONS` (BR-08): never shown nor written. »
- settings + Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but the flow settings of BR-32 (BR-08) and the `SELO_MODE` they replace (BR-33): never shown nor written. »
- project ~ BR-20 — « the dev agent or « Merge automatique » (`workbench` FR-11, FR-35, `dev-agent` BR-17) » → « the dev agent or Selo Ops under « Merge : Seul quand rien n'attend » (`workbench` FR-11, FR-35, `dev-agent` BR-17, `settings` BR-35) »
- dev-agent ~ BR-17 — « it lands only on the person's explicit request in its session, or, while its project's « Merge automatique » is on (`settings` BR-21), every « Prêt » entry of its project by itself, as its events give them (`session` BR-41), several as one train; » → « it lands only on the person's explicit request in its session, Selo Ops landing the rest (`settings` BR-35); »
- session ~ BR-41 — « (BR-71) and, for a dev agent whose project's « Merge automatique » is on (`settings` BR-21), no entry « Prêt » of its worktree, which » → « (BR-71), which »
- projects ~ FR-26 — « Under the project's facts (FR-05), « Réglages selo » offers « Mode » (« Hérité · Manuel · Supervisé · Auto ») and « Questions » (« Hérité · Aucune · Imprévus · Métier · Toutes ») for this project (`settings` BR-08) » → « Under the project's facts (FR-05), « Réglages selo · {project} » offers « Revue » (« Fonctionnel · Fonctionnel + dev », each with one line of what stops the person, « Personnalisé » shown while « Avancé » sets another value, `settings` BR-34), then « Avancé », folded by default, one row per flow setting (`settings` BR-32), each « Hérité » or one of its values, « Branche cible » a field holding a branch name (a name git would refuse is never saved: the text stays, « Nom de branche invalide… » under it), and under them « Enregistré pour toi dans ce projet (.claude/settings.local.json) ; tes collègues ont les leurs. La branche de base vient de selo.yaml. » »
- projects ~ FR-26 — « (« Hérité · Supervisé ») » → « (« Hérité · Seuls ») »
- projects ~ FR-27 — « disables both selectors » → « disables every selector »
- projects ~ FR-27 — « « Hérité » for both » → « « Hérité » for each »
- sessions-live + FR-221 — Under « Fonctionnel » (`settings` BR-34), a review whose kind holds `code` shows in place of « Le code » and « Voir les {n} fichiers » (FR-216) the red alert « Ce travail touche la base, les droits ou les données : {raison} », and no line of code nor file list.
- sessions-live + FR-222 — « Nouvelle session » shows its project's « Revue » (`settings` BR-34) in its header, and « Nouveau worktree » opens on when the project's settings set « Worktree » to « Toujours », off when « Jamais » (`settings` BR-32), the person's change holding for this launch only; while neither file sets it, FR-49's last choice still applies.
- workbench ~ FR-01 — « its header names the project and its effective mode (« Mode : Manuel », `settings` BR-08) » → « its header names the project and its « Revue » (« Revue : Fonctionnel + dev », `settings` BR-34) »
- workbench - FR-66 — « « Réglages du projet » (FR-58) also offers « Merge automatique », a switch (`settings` BR-21), … a failed read or save putting it back with its reason (FR-10). »
- app ~ FR-08 — « then the choices « Mode » (« Manuel · Supervisé · Auto ») and « Questions » (« Aucune · Imprévus · Métier · Toutes ») (`settings` BR-02) » → « then the flow settings of `settings` BR-32 but « Branche cible » (`settings` BR-02) »
- help ~ FR-18 — « « Vos réglages » shows the person's four selo settings, set in the `env` block of `~/.claude/settings.json` and read by the next new session, « Mode » and « Questions » also set in « Réglages » or per project in its view (`settings` BR-08): » → « « Vos réglages » shows the person's selo settings, set in the `env` block of `~/.claude/settings.json` and read by the next new session, the nine flow settings also set in « Réglages » (all but « Branche cible ») or per project in its view (`settings` BR-08, BR-32): »
- help ~ FR-18 — « `SELO_MODE` (the approvals, `settings` BR-02: « Manuel » by default, « Supervisé », « Auto », a conflict, a dirty file or a red suite always stopping a landing), » → « `SELO_COMMITS` and `SELO_MERGE` (the approvals: « Je valide » and « Je le lance » by default, « Seuls » and « Seul quand rien n'attend », a conflict, a dirty file or a red suite always stopping a landing; the former `SELO_MODE` only read until a save, `settings` BR-33), »
- help ~ FR-18 — « « Toutes » by default) and `SELO_MODELS={preset}` » → « « Toutes » by default), the six other flow settings of `settings` BR-32, named in one entry, and `SELO_MODELS={preset}` »
- help ~ FR-05 — « unless their mode is « Supervisé » or « Auto » » → « unless their « Commits » is « Seuls » (`settings` BR-32) »

## Mockup
[Sections 3 and 4: the project's settings panel and the two flows; the two choices simplify its presets](../mockups/2026-12-13-review-expected.html#reglages) · [the flows](../mockups/2026-12-13-review-expected.html#modes)

## Business decisions
- One choice, not presets → « Revue » sets « Relecture du code » alone (« Non » / « Si utile »); the eight other settings keep their own values in « Avancé », so that choosing never changes commits, merge or questions behind the person's back.
- « Fonctionnel » → a work touching the database, the rights or the data always stops (review held, lot 3's hold), with an alert and no code shown. « Fonctionnel + dev » → the code review stops it only when risky; else the code stays viewable without blocking (lot 3's « Voir les fichiers »).
- Nothing set → « Fonctionnel + dev » (code review « Si utile »): lot 3's display unchanged until the person chooses.
- « Mode » → split into « Commits » and « Merge », read until a save converts it (BR-33); « Merge automatique » → « Merge : Seul quand rien n'attend », Selo Ops landing, never a held entry.

## Technical defaults
- Port, not merge → `project-settings`' api and web code re-applied on this worktree's files, its tests with it; ids renamed to this delta's (BR-27→32, BR-28→33, BR-30→35, FR-200→222); its presets (`PROJECT_PRESETS`, BR-29, FR-201) dropped, `preset` in the PUT replaced by `choice` (`functional`, `functionalDev`), the GET returning the derived choice.
- BR-35's tick → `project-settings`' `createAutoLanding`, the oldest « Prêt » entry not held (lot 3's `isHeld`), so a held entry never blocks the queue behind it; lot 3's « Merge automatique » skip and `AUTOMERGE_LINE` go with the former setting.
- FR-221 → the review panel reads the project's effective « Relecture du code » now (the project settings' cached read), not the one the run had; `no` hides « Le code » and the files whatever the kind.

### Decided during build
- PUT `choice` beside a `SELO_CODE_REVIEW` → the key given wins, the choice then read « Personnalisé »; `custom` is never a choice to send (400) (as the ported presets did with their keys).
- Lot 3's test of « Merge automatique » skipping a held entry → dropped with the former setting; BR-35's tick tested instead on a held entry skipped (the next one landed) and on a held entry alone (nothing launched).
- A finished landing session in the auto-landing tests → a run « Job done », not an ended session with no run, which lots 1 to 3 read as starting.
- « Revue »'s « Personnalisé » → a disabled third option shown only while it holds, both choices' lines always listed under it (a line each, as FR-26 says).
- FR-221 while the project's settings are read → neither « Le code » nor the alert (no code flashes under « Fonctionnel »); unreadable settings or a session outside a listed project → lot 3's display.
- The project block's preset tag of `project-settings` (its FR-201) and its footer tolerance → not ported: neither is in this delta.
- A project's `SELO_MODE` beside the user file's `SELO_MERGE=auto` → the project's mode reads « Merge : Je le lance » at its level and is written as `SELO_MERGE=ask` on its first save (BR-33, BR-35 worded so; `project-settings` BR-28's choice kept: a project that chose its own approvals keeps landings asked, the safe side, no choice lost).
- An unreadable project file (or user file, while the project's holds no `SELO_MERGE`) → Selo Ops lands nothing: BR-35 fails closed.
- « Fonctionnel »'s alert → the review's reason shown without its own « Code à relire : » prefix, the alert already saying it.
- « Nouvelle session »'s header and the Dashboard Projet's subtitle → one word, « Revue : {choix} », « Personnalisé » included.

## Plugin side
For the person to ship in web-factory (never written here): `project-settings`' selo-flow stage (4d93ae02) reading the nine keys; under `SELO_CODE_REVIEW=no`, a work touching the database schema, the rights or the data still ends with `Review: functional+code — {what it touches}`; under `useful`, a risky change (those, an API contract changed, a very big change) the same; `open` never holds on code.

## Stages
1. api — `feat(review-choice): api — nine flow settings per project, Revue choice, Selo Ops lands under Merge: Seul, held entries skipped`
2. web — `feat(review-choice): web — Réglages selo with Revue and Avancé, Fonctionnel review alert, launch window, project header`

## Tests
- api: each key saved, « Hérité » removing it; choice derived (Non, Si utile, other → Personnalisé) and written as one key; `SELO_MODE` and the former « Merge automatique » read then converted on first save; symlink and unreadable file refused as today; BR-35: one landing at a time, oldest first, a held entry skipped, none under « Je le lance »; BR-41 event without the automerge clause.
- web: panel's choice and folded « Avancé », a row change turning the choice « Personnalisé »; FR-221 under `no` (no code tab, no files, alert), unchanged under `useful`; launch window's worktree default.
- browser: demo, Projects « Réglages selo » at 1280 and 360 px, « Fonctionnel » chosen and saved, « Avancé » unfolded; a code review on a « Fonctionnel » project showing the alert and no code.

Changelog: fragments-keep — at the build's end, one more French line in `.planning/changelog.d/ticket-session-sync.md` (`- Ajouté — …`), lots 1 to 3 kept, no `VERSION` change.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
