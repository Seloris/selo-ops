# A project's selo settings: nine settings, four presets

Pages: `projects`, `workbench`, `sessions-live` · Domain: `settings`, `dev-agent`, `session`, `app` · Components: `selo-flow`, `selo-feed`, `api`, `web`

Ticket #259, part 2 of 5. Needs `plugin-move` (the plugin is a component here). The review, target-branch and reflection settings are stored and shown here; `review-loop`, `branch-track` and `reflection` honour them. Draft in the worktree `review-expected`: no squash, no landing registration, never pushed.

## Spec delta
- settings + BR-22 — A project's flow settings are nine keys of the `env` block, each a value or « Hérité » (BR-08): « Questions en route » `SELO_QUESTIONS` (BR-02's values), « Commits » `SELO_COMMITS` (« Seuls » `auto` · « Je valide » `ask`), « Un seul commit » `SELO_SINGLE_COMMIT` (« Oui » `on` · « Non » `off`), « Worktree » `SELO_WORKTREE` (« Toujours » `always` · « Jamais » `never`), « Review fonctionnelle » `SELO_REVIEW` (« Si utile » `useful` · « Toujours » `always`), « Relecture du code » `SELO_CODE_REVIEW` (« Non » `no` · « Possible sans bloquer » `open` · « Si utile » `useful` · « Toujours » `always`), « Merge » `SELO_MERGE` (« Seul quand rien n'attend » `auto` · « Je le lance » `ask`), « Branche cible » `SELO_TARGET` (a branch name; absent: the base branch of `selo.yaml`) and « Réflexion » `SELO_REFLECTION` (« Notes seule, le reste proposé » `notes` · « Tout proposé » `propose` · « Non » `off`); set nowhere, each takes its default: « Toutes », « Je valide », « Non », « Jamais », « Si utile », « Possible sans bloquer », « Je le lance », the base branch, « Notes seule, le reste proposé », an unknown value reading as its default.
- settings + BR-23 — While neither file holds `SELO_COMMITS` or `SELO_MERGE`, `SELO_MODE` still reads for them, the project's file first (« Manuel »: « Je valide » and « Je le lance »; « Supervisé »: « Seuls » and « Je le lance »; « Auto »: « Seuls » and « Seul quand rien n'attend »), and a project whose former « Merge automatique » is on in Selo Ops' data reads « Merge » as « Seul quand rien n'attend »; the first save of a file writes the values they stood for and removes its `SELO_MODE` (the project's save also clearing its former « Merge automatique »), so that no choice is lost.
- settings + BR-24 — The preset is read from the nine effective values, never stored: « Tout automatique » (Aucune, Seuls, Oui, Toujours, Si utile, Possible sans bloquer, Seul, la base, Notes seule), « Développeur » (Imprévus, Seuls, Non, Toujours, Si utile, Si utile, Seul, any branch, Tout proposé), « Prudent » (Toutes, Je valide, Non, Jamais, Toujours, Toujours, Je le lance, la base, Tout proposé), else « Personnalisé »; choosing a preset writes its values in the project's file at once, « Développeur » keeping the branch set.
- settings ~ BR-02 — « `SELO_MODE`, the approvals (« Manuel » `manual`, the default: a commit on the base branch and a worktree's landing both wait for the person's yes; « Supervisé » `supervised`: commits go without asking, the landing asks; « Auto » `auto`: neither asks), and » → « the flow settings of BR-22 but « Branche cible », and »
- settings ~ BR-08 — « A project's own selo settings are `SELO_MODE` and `SELO_QUESTIONS` in the `env` block » → « A project's own selo settings are the nine flow settings of BR-22 in the `env` block »
- settings - BR-21 — « « Merge automatique » is a setting of Selo Ops itself for each project, … on, the project's dev agent lands its « Prêt » entries by itself (`dev-agent` BR-17). »
- settings + BR-25 — While a project's « Merge » is « Seul quand rien n'attend », Selo Ops itself starts the landing of each « Prêt » entry of the project (`project` BR-07), oldest first, one landing at a time, as « Merger » does (`workbench` FR-11), whatever session made the work.
- dev-agent ~ BR-17 — « it lands only on the person's explicit request in its session, or, while its project's « Merge automatique » is on (`settings` BR-21), every « Prêt » entry of its project by itself, as its events give them (`session` BR-41), several as one train; » → « it lands only on the person's explicit request in its session, Selo Ops landing the rest (`settings` BR-25); »
- session ~ BR-41 — « (BR-71) and, for a dev agent whose project's « Merge automatique » is on (`settings` BR-21), no entry « Prêt » of its worktree, which » → « (BR-71), which »
- projects ~ FR-26 — « Under the project's facts (FR-05), « Réglages selo » offers « Mode » (« Hérité · Manuel · Supervisé · Auto ») and « Questions » (« Hérité · Aucune · Imprévus · Métier · Toutes ») for this project (`settings` BR-08) » → « Under the project's facts (FR-05), « Réglages selo » offers « Préréglage » (« Tout automatique · Développeur · Prudent · Personnalisé », `settings` BR-24), then one row per flow setting (`settings` BR-22), each « Hérité » or one of its values, « Branche cible » a field holding a branch name, and under them « Enregistré pour toi dans ce projet (.claude/settings.local.json) ; la branche de base vient de selo.yaml. » »
- projects ~ FR-27 — « disables both selectors » → « disables every selector »
- workbench - FR-66 — « « Réglages du projet » (FR-58) also offers « Merge automatique », a switch (`settings` BR-21), … a failed read or save putting it back with its reason (FR-10). »
- app ~ FR-08 — « then the choices « Mode » (« Manuel · Supervisé · Auto ») and « Questions » (« Aucune · Imprévus · Métier · Toutes ») (`settings` BR-02) » → « then the flow settings of `settings` BR-22 but « Branche cible » (`settings` BR-02) »
- sessions-live + FR-186 — « Nouvelle session » shows its project's preset (`settings` BR-24) in its header, and « Nouveau worktree » opens on when the project's own file sets « Worktree » to « Toujours », off when « Jamais » (`settings` BR-22), the person's change holding for this launch only; while neither file sets it, FR-49's last choice still applies.
- sessions-live + FR-187 — A project block's header (FR-12) shows the project's preset (`settings` BR-24) as a tag, « Développeur » with a code icon.

## Mockup
[Sections 3 and 4, the settings and presets; plates « Les réglages du flux d'un projet » and « Les réglages » (360 px)](../mockups/2026-12-13-review-expected.html#reglages)

## Business decisions
- Where the settings live → each person's `.claude/settings.local.json` of the project, inherited from their user file; the base branch stays in `selo.yaml` (mockup point 1a).
- Defaults while nothing is set → today's behaviour kept (« Je valide », « Je le lance », « Toutes », « Jamais »), with no systematic review (« Si utile », code « Possible sans bloquer »): nothing changes for a project until a preset is chosen.
- « Merge automatique » → becomes « Merge : Seul quand rien n'attend » for every work of the project, and Selo Ops itself lands, no longer the dev agent (one lander, BR-25).
- « Mode » → split into « Commits » and « Merge »; still read until a save converts it (BR-23), as `SELO_LAND` was.
- The dev agent keeps `--questions none` and `--worktree` as `dev-agent` BR-03 and BR-12 say: a project's « Questions » and « Worktree » apply to the works the person launches.

## Technical defaults
- Plugin → `settings.mjs` reads the new keys (`commit` from `SELO_COMMITS`, `land` from `SELO_MERGE`, `SELO_MODE` for either while absent) and prints `worktree`, `review`, `codeReview`, `target`, `reflection` too; `pilot` adds `--worktree` when `worktree` is `always` and the prompt has none; `rules.md`, `rules-autonomous.md` and `docs/manifest.md` say so; a fragment `plugins/selo-flow/changelog.d/project-settings.md` (`minor`; each blueprint of #259 names its fragments after itself). `pilot` reads the settings once at its start and passes them to its steps as options, so a step never reads another copy.
- Footer tolerance, shipped here, a version before any writer (`review-loop`) → `selo-feed`'s `footer.mjs` and the web's `markdownShapes.ts` accept and ignore any `{Word}: …` line they do not know after the heading, one fixture case each; fragment `plugins/selo-feed/changelog.d/project-settings.md` (`patch`).
- API → the project settings route takes the nine keys, the preset computed server-side; the old `automerge` data read only for BR-23; Selo Ops' own landing loop beside the dev agent's watch.

### Decided during build
- `settings.mjs`'s `mode` → kept, printing `SELO_MODE`'s value (or its migration) for compatibility; the rules decide on `commit` and `land` only (smallest change, no reader of `mode` left in the plugin).
- `SELO_COMMITS` and `SELO_MERGE` → each falls back to `SELO_MODE` on its own when absent or empty; an unknown value reads as `ask`, never as `SELO_MODE` (the file holds the key: BR-22's unknown-as-default).
- `SELO_TARGET` → printed as the trimmed branch name, `null` when absent or not a git branch name (spaces, `..`, a leading `-`, `.lock`, a trailing `/`); `settings.mjs` never reads `selo.yaml`, `null` reading as the manifest's `baseBranch` (a value passed to git, validated at the boundary).
- `pilot`'s `worktree: always` → adds ` --worktree` alone, never on `land`, nor when the session is already on a branch other than `baseBranch` (no nested worktree).
- Docs → the settings documented in `rules.md` **Settings**, `docs/manifest.md` **Flow settings** and `docs/cheatsheet.md`; every rule that decided on `SELO_MODE` now names `commit` or `land` (`rules-worktree.md`, `rules-landing.md`, `rules-single-commit.md`, `rules-orchestrator.md`, `fastlane`, `README.md` too: `plugin.md`'s reference-in-sync rule).
- Footer tolerance → an unknown line is `{Word}: …` with a capitalised word (letters and `-`) right before the colon and a space or the end after it; a sentence holding a colon (`And one more thing: why?`) still voids the footer.

## Stages
1. selo-flow — `feat(project-settings): selo-flow — nine flow settings read, SELO_MODE kept for compatibility`
2. selo-feed — `fix(project-settings): selo-feed — an unknown footer line never voids the footer`
3. api — `feat(project-settings): api — flow settings and presets of a project, Selo Ops lands under Merge: Seul`
4. web — `feat(project-settings): web — Réglages selo panel with presets, launch window, project header, footer tolerance`

## Tests
- selo-flow: `settings.test.mjs`: each key's values, unknown and absent; every `SELO_MODE` value mapped when the new keys are absent, a new key winning; `SELO_LAND` migration still read.
- selo-feed: `footer-cases`: a footer with an unknown `Foo: …` line is still done, its other lines read; a line that is not `{Word}:` still voids it.
- api: each key saved and « Hérité » removing it; preset derived for the three presets and « Personnalisé »; choosing a preset writes its values; `SELO_MODE` and the former « Merge automatique » read, then converted on first save; symlink and unreadable file refused as today; BR-25: one landing at a time, oldest first, none under « Je le lance ».
- web: panel's rows, a change turning the preset to « Personnalisé »; launch window's worktree default from the setting, FR-49's choice while unset; `markdownShapes` on the same footer cases.
- browser: Projects page « Réglages selo » at 1280 and 360 px, a preset chosen and saved; « Nouvelle session » shows the preset.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [ ] Stage 3 — api
- [ ] Stage 4 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
