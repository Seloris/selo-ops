# A project's selo settings: nine settings, four presets

Pages: `projects`, `workbench`, `sessions-live` · Domain: `settings`, `dev-agent`, `session`, `app` · Components: `selo-flow`, `selo-feed`, `api`, `web`

Ticket #259, part 2 of 5. Needs `plugin-move` (the plugin is a component here). The review, target-branch and reflection settings are stored and shown here; `review-loop`, `branch-track` and `reflection` honour them. Draft in the worktree `review-expected`: no squash, no landing registration, never pushed.

## Spec delta
- settings + BR-22 — A project's flow settings are nine keys of the `env` block, each a value or « Hérité » (BR-08): « Questions en route » `SELO_QUESTIONS` (BR-02's values), « Commits » `SELO_COMMITS` (« Seuls » `auto` · « Je valide » `ask`), « Un seul commit » `SELO_SINGLE_COMMIT` (« Oui » `on` · « Non » `off`), « Worktree » `SELO_WORKTREE` (« Toujours » `always` · « Jamais » `never`), « Review fonctionnelle » `SELO_REVIEW` (« Si utile » `useful` · « Toujours » `always`), « Relecture du code » `SELO_CODE_REVIEW` (« Non » `no` · « Possible sans bloquer » `open` · « Si utile » `useful` · « Toujours » `always`), « Merge » `SELO_MERGE` (« Seul quand rien n'attend » `auto` · « Je le lance » `ask`), « Branche cible » `SELO_TARGET` (a branch name; absent: the base branch of `selo.yaml`) and « Réflexion » `SELO_REFLECTION` (« Notes seule, le reste proposé » `notes` · « Tout proposé » `propose` · « Non » `off`); set nowhere, each takes its default: « Toutes », « Je valide », « Non », « Jamais », « Si utile », « Possible sans bloquer », « Je le lance », the base branch, « Notes seule, le reste proposé », an unknown value reading as its default.
- settings + BR-23 — While neither file holds `SELO_COMMITS` or `SELO_MERGE`, `SELO_MODE` still reads for them, the project's file first (« Manuel »: « Je valide » and « Je le lance »; « Supervisé »: « Seuls » and « Je le lance »; « Auto »: « Seuls » and « Seul quand rien n'attend »), and a project whose former « Merge automatique » is on in Selo Ops' data reads « Merge » as « Seul quand rien n'attend »; the first save of a file writes the values they stood for and removes its `SELO_MODE` (the project's save also clearing its former « Merge automatique »), so that no choice is lost.
- settings + BR-24 — The preset is read from the nine effective values, never stored: « Tout automatique » (Aucune, Seuls, Oui, Toujours, Si utile, Possible sans bloquer, Seul, la base, Notes seule), « Développeur » (Imprévus, Seuls, Non, Toujours, Si utile, Si utile, Seul, any branch, Tout proposé), « Prudent » (Toutes, Je valide, Non, Jamais, Toujours, Toujours, Je le lance, la base, Tout proposé), else « Personnalisé »; choosing a preset writes its values in the project's file at once, « Développeur » keeping the branch set.
- settings ~ BR-02 — « `SELO_MODE`, the approvals (« Manuel » `manual`, the default: a commit on the base branch and a worktree's landing both wait for the person's yes; « Supervisé » `supervised`: commits go without asking, the landing asks; « Auto » `auto`: neither asks), and » → « the flow settings of BR-22 but « Branche cible », and »
- settings ~ BR-08 — « A project's own selo settings are `SELO_MODE` and `SELO_QUESTIONS` in the `env` block » → « A project's own selo settings are the nine flow settings of BR-22 in the `env` block »
- settings ~ BR-03 — « off (`SELO_ROUTING`, `SELO_SINGLE_COMMIT`), « Manuel » or « Toutes » leaves `env` » → « off (`SELO_ROUTING`, `SELO_SINGLE_COMMIT`) or a flow setting's default (BR-22) leaves `env` »
- settings ~ BR-08 — « (the key absent, any other value read as such) » → « (the key absent; any other value reads as the setting's default, as the selo plugin reads it, BR-22) »
- settings ~ BR-08 — « an explicit « Manuel » or « Toutes » is written » → « an explicit default is written »
- settings ~ BR-09 — « removes `SELO_COMMIT`, `SELO_PILOT` and `SELO_LAND` and writes the mode and questions they stood for when not the default » → « removes `SELO_COMMIT`, `SELO_PILOT`, `SELO_LAND` and `SELO_MODE` and writes the questions, « Commits » and « Merge » they stood for when not the default (BR-23) »
- settings - Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but `SELO_MODE` and `SELO_QUESTIONS` (BR-08): never shown nor written. »
- settings + Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but the flow settings of BR-22 (BR-08) and the `SELO_MODE` they replace (BR-23): never shown nor written. »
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
- workbench ~ FR-01 — « its header names the project and its effective mode (« Mode : Manuel », `settings` BR-08) » → « its header names the project and its preset (« Préréglage : Développeur », `settings` BR-24) »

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
- API effective values → the project's file laid over the user file (`{...user, ...project}`, as Claude Code gives a session its env), read by a copy of `settings.mjs`'s logic: an unknown or empty project value reads as its default, no longer « Hérité » (`~ BR-08` lines added: what a session really reads); `inherited` is the user file read alone.
- BR-23 → `values` show what SELO_MODE and the former « Merge automatique » stood for, only for a key neither file holds; any save that writes the project's file writes them and drops SELO_MODE (even when the keys given are already held), the former « Merge automatique » cleared by any project save not refused (« Hérité » included), never on a refused one. The user file converts the same way, a default never written (BR-03, `~ BR-03` line); SELO_MODE is no longer accepted in a save.
- PUT `/v1/projects/{id}/settings` → each of the nine keys optional (absent: unchanged, null: « Hérité »), plus `preset` (`fullAuto`, `developer`, `careful`), whose values the server writes, the keys given winning, « la base » written as SELO_TARGET removed, « Développeur » leaving it; SELO_TARGET refused 400 unless a git branch name (the plugin's rule). The presets live in the API alone (`PROJECT_PRESETS`): the web sends `preset`, never the values.
- Preset « la base » → SELO_TARGET unset or equal to the project's base branch (`project` BR-15); nothing set reads « Personnalisé » (« Si utile » review is not « Prudent »).
- The user file's « Réglages » (BR-02, `app` FR-08) → `PATCH /v1/settings` takes the eight flow settings but SELO_TARGET, a default refused as today; `values` no longer has SELO_MODE.
- BR-25 loop → its own tick (`createAutoLanding`), run by `server.ts` every 10 s in Selo Ops' base checkout only, as the worktree sweep (a worktree's dev API has its own data: two APIs would land the same entry); oldest « Prêt » entry not orphan nor launched, while no landing of the project runs or starts, through `launchLanding` (Merger's refusals, the quota guard included); a refusal logged once per project and message, never retried for a commit already launched.
- FR-186, FR-187's preset and worktree default → the web reads `GET /v1/projects/{id}/settings` once per project shown (cached, refreshed on its save, never polled: the call runs a git check), no list response changed.
- Former « Merge automatique » → its routes, the dev agent's automerge wake and `AUTOMERGE_LINE`, `list_landings`' `automerge` removed; the dev agent's instructions say it lands on the person's request alone, Selo Ops landing the rest.
- The Dashboard Projet's header « Mode : Manuel » (`workbench` FR-01), left without a mode by BR-22 → shows the preset, « Préréglage : Développeur » (`~ FR-01` line added; the delta had no line for it).
- Projects' « Réglages selo » → only the key changed is sent (or `preset`), never the whole row set, so a value the panel does not know is never rewritten; a key the project's file holds with an unknown or empty value shows the default selected, as the API's effective read (not « Hérité »); « Personnalisé » a disabled option, the preset shown while another key saves staying the read one until the answer derives it; « Branche cible » a field saved when left or on Entrée, emptied for « Hérité », its placeholder « Hérité · {branch} » (« la base » while nothing is inherited), a refused name showing the save's error.
- « Nouvelle session » (FR-186) → the preset as a tag beside « Fermer »; « Nouveau worktree » from the project's file over the user's (the user's raw `SELO_WORKTREE` from the user settings), an unknown or empty value of the file holding the key as « Jamais », as the session's env reads it; while a file sets it, the person's change is not remembered (FR-49), and the window waits for the user settings' read (or its failure) before presetting; the Dashboard Projet's launcher gets the same through the same hook.
- The user's « Réglages » (app FR-08) → « Commits », « Worktree », « Review fonctionnelle », « Relecture du code », « Merge » and « Réflexion » as choices after « Questions », « Un seul commit par travail » keeping its switch; only « Questions » keeps a line of description per value.
- A project's settings read → `staleTime: Infinity` (no refetch on focus or mount: the call runs a git check), still invalidated by a save of the user's settings; FR-187 reads one per listed project of the blocks shown, through the same cache.
- Help FR-18 still describes `SELO_MODE` → left as it is (no delta line), an open point for the spec merge.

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
- [x] Stage 3 — api
- [x] Stage 4 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
