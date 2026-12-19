# Advanced dev mode: step-by-step development with live code review

Pages: `sessions-live` · Domain: `session`, `settings`, `app` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`, `web`

For one feature, the person moves forward with the session as if coding it: the plan of files first, then one file at a time, read, edited or commented in a VS Code-like editor, validated before the next. Ticket #273.

## Spec delta
- session + BR-96 — A session launched with « Dev pas à pas » (`--step-by-step`) announces, before any code, its dev plan: the files to create or change in the order of the project's layers, its test files first, each with what it does, and the files reused unchanged (a build: one plan per stage, before that stage's files); it then writes one file of the plan per turn, each turn ending on its plan, one file or a plan change it asks, which Selo Ops reads from the export, and never writes a file the person has not reached nor changes the plan without asking.
- session ~ BR-04 — « … « Review attendue » (BR-93) or « Arrêtée »; … » → « … « Review attendue » (BR-93), « Plan à valider », « Fichier à valider », « Changement de plan à valider » (BR-97) or « Arrêtée »; … »
- session + BR-97 — A step-by-step session whose turn ended on its plan, a file or a plan change (BR-96) is « Plan à valider », « Fichier à valider » or « Changement de plan à valider », and counts as « Attend ta réponse » wherever a state that asks for the person counts (BR-61, `settings` BR-17); « Valider », « Envoyer le retour », « Refuser » and « Finir sans moi » reach it as a reply (BR-28) only, so that it moves on only on the person's word.
- session + BR-98 — The person's edits to a file reach it only on « Valider » of that file: Selo Ops writes them in the session's folder, refused when the file is not the one the session waits on or changed on disk since it was shown, and the reply names the file validated with the person's edits, which the session keeps as they are, and, with « Formater à la validation » on (`settings` BR-36), asks it to format the file with the project's own formatter, a project with none leaving it as is; a feedback sent with edits pending carries them as a diff for the session to keep, the file left unwritten.
- session + BR-99 — The person changes the plan through a feedback, on the plan or on a file: rename, remove or add a file, reorder, as a refactor request the session answers with its revised plan to validate again; a validated file is read again from the plan and changed only through such a feedback; a test that fails at the end on a validated file reopens it step by step with the fix proposed, never fixed alone.
- session + BR-100 — Once its last file is validated, the session goes on as its lane does without the mode (the suites, the browser test, the spec, the commits and their yeses, the review), its commits never one per file; « Finir sans moi » lets it write the files left without stopping; the mode is never turned on after the launch.
- settings ~ BR-01 — « …, a landing entry's removal aside (`session` BR-01); … » → « …, a landing entry's removal and a file validated with the person's edits (`session` BR-98) aside (`session` BR-01); … »
- settings + BR-36 — « Éditeur de code » is a setting of Selo Ops itself, kept in its own data, never in Claude Code's settings file (BR-01), the same for every browser: « Thème » (« Suivre Selo Ops », the default, « Dark+ », « Light+ », « Monokai », « GitHub Dark », « Contraste élevé »), « Taille du texte » (11 to 20 px, 13), « Tabulation » (« Suivre le projet », the default, 2 or 4), « Retour à la ligne » (off), « Mini-carte » (on), « Différences » (« Côte à côte », the default, or « En ligne »), « Raccourcis » (« VS Code », the default, or « Vim »), « Formater à la validation » (on); a value outside these is refused and nothing is written, one kept that no longer reads as these reads as its default.
- app + FR-42 — The « Éditeur de code » section of « Réglages » holds the settings of `settings` BR-36, the languages recognised from a file's extension (TypeScript, TSX / JSX, JavaScript, C#, SQL, HTML, CSS / SCSS, JSON, YAML, Markdown, Shell / PowerShell, Python « + {n} autres »), and a preview of two files that follows the settings as they change.
- sessions-live + FR-223 — « Dev pas à pas », a switch with `--step-by-step` and « pour cette session » beside it, under « Nouveau worktree » for « Simple »'s three pilot cards and, in « Avancé », for « Laisser selo choisir la voie », « Changer quelque chose » and « Construire un blueprint », off at each window and never remembered (FR-49), puts `--step-by-step` in the foot's command before `--questions`, and the launch recap (FR-61) then shows « Dev pas à pas » and « Tu valides le plan, puis chacun des fichiers. La session ne va jamais plus vite que toi. »; no other choice offers it, nor « Changer quelque chose » while « Itérer » is on.
- sessions-live + FR-224 — A step-by-step session's detail (`session` BR-96) carries « Pas à pas » beside its state and its step « Construction · plan », « · fichier {n} sur {N} » or « · vérification » (FR-215); « Plan de dev · {N} fichiers, dans cet ordre » lists the plan grouped as « Tests » then each component, each file numbered with its path, « Nouveau » or « Modifié » and its line, « Réutilisé sans changement » beside it, then « Un changement dans le plan ? » with « Envoyer le retour » and « Valider le plan et commencer ».
- sessions-live + FR-225 — On a file, the detail shows its progress (« {v} validés · {w} à valider · {a} à venir »), the plan as a rail with each file's state (« Validé », « · {n} retour(s) », « · modifié par toi », « À valider », « À venir ») and « Voir le plan », then the file's path, « Nouveau » or « Modifié », the session's line on it and an editor as VS Code's: colours of the file's language, search, multi-cursor, folding, usual keys, a status bar (line and column, language, theme), the lines the person changed marked with their count; then « Un retour sur ce fichier ? », « Envoyer le retour », « Annuler mes modifications » and « Valider et passer au fichier {n+1} »; pending edits stay in this browser until validated or cancelled.
- sessions-live + FR-226 — A file that existed opens on « Ce qui change · +{a} −{r} », the file as last committed on the left, read-only, and the new one on the right, editable, « En ligne » putting both in one column, beside « Fichier entier »; after a feedback, « La session reprend le fichier {n} » shows the feedback until « Version {k} à valider » comes back, opening on « Depuis ta lecture · +{a} −{r} ».
- sessions-live + FR-227 — A plan change the session asks shows « Changement de plan à valider · avant le fichier {n} », its reason, the files added, removed or renamed, the plan's new count and numbers, « Refuser, garder le plan » and « Accepter le changement »; « Finir sans moi », in the header while the session waits on the plan or a file, asks « Laisser la session finir seule ? » first.
- sessions-live + FR-228 — Once every file is validated, the detail shows « Vérification », « {N} fichiers validés · {m} modifiés par toi · {k} retours · {j} ajoutés en route » and the session's state and step; in the list, the row and the card carry « Pas à pas · {n}/{N} » and, while it waits, the current file's name, or « reprend après ton retour » while it rewrites it.
- sessions-live + FR-229 — Below 640 px, the plan folds into the progress bar and « Voir le plan · {N} fichiers », the editor takes the width and scrolls sideways, editable, and the buttons stack full width, 44 px high, « Valider » first.

## Mockup
[The mode on in « Nouvelle session », the plan, a file, a changed file's diff, a feedback's version, a plan change, the end, the list, the phone, « Éditeur de code »](../mockups/2026-12-19-advanced-dev-mode.html)

## Business decisions
- Which lanes? → The pilot (fastlane; blueprint and mockup: their build), the fastlane and the build; never « Confier à l'agent », an orchestrator, a review, a grill, a free session (they run without the person, or write no code).
- The person's edits → written to the file when they validate it (the person's decision), never on each keystroke; « Formater à la validation » runs the project's own formatter, none when the project has none.
- The plan → the person asks for a refactor through a feedback: rename, remove, add, reorder (the person's decision); a validated file reopens only through a feedback or a failing test; the session asks before any change of its own.
- Tests and commits → test files first in the plan, the suites at the end, a failure reopening its file; commits as the lane makes them, never per file.
- The mode → chosen at launch for one session, off by « Finir sans moi », never on mid-way; editing on the phone too; the editor settings belong to the person, in Selo Ops, with the drawn VS Code themes.

### Decided during build
- Pilot's blueprint lane with the mode → once its blueprint is committed, pilot chains the build in the same session, interactive mode too (the mode is never remembered: a build in a new session would run without it); a UX novelty still stops at its blueprint.
- « Changer quelque chose » with « Itérer » on → no « Dev pas à pas » switch (the lane refuses both, stage 1), said in FR-223's delta line.
- « Tabulation » « Suivre le projet » → the file's own indentation, read by the editor (no project setting is served).
- « Vérification »'s suites and browser test → the session's state and step line in their place, FR-228's delta line says it (departure: the export carries no state per suite).
- « La session reprend le fichier {n} »'s feedback → the text sent last from this browser (no field holds it); none known, the line alone.

## Technical defaults
- Editor → `monaco-editor` + `@monaco-editor/react` bundled (no CDN), lazy-loaded on the step-by-step view and the settings preview only; Vim through `monaco-vim`; Monokai and GitHub Dark as theme data (CodeMirror 6 lighter but no VS Code diff editor).
- Protocol → selo-flow writes the plan as JSON outside the repository and marks `ops.mjs step {plan|file|change|done}` with it; selo-feed's hook copies the plan and the current step into the session's run in the export; a step turn ends on its `Status:` line, never a question nor a footer.
- Pilot → with `--step-by-step` it runs the fastlane or the build in its own session, never a subagent, so each step waits on the person whatever `--questions`; the blueprint itself stays as today.
- Write → an api route on the session takes the file's content and the hash it was shown with: only the current file, inside the session's folder (no link out), else 409.
- Diffs → before: the file at the folder's `HEAD`; « Depuis ta lecture »: Selo Ops keeps each version shown per session in its data.
- Replies → fixed English instructions, the person's text quoted; `--step-by-step` added to the launch command's options.
- Editor settings → kept and served as « Sons » are.

### Decided during build
- Protocol's home → one rule file, `reference/rules-step-by-step.md`, the three skills pointing to it (each rule in one place).
- Plan file → `{git-common-dir}/selo/steps/{name}.json` (blueprint's name, or the fastlane's work named like a blueprint), its absolute path the step mark's last argument, so selo-feed reads it with no session id; JSON `{lane, stage, files[{n, path, component, test, kind, line, state, feedbacks, edited, added}], reused[{path, line}], current, version, change}`.
- Replies → Selo Ops' messages start with `Step-by-step:`; the rules give their meaning (plan validated, file validated with edits and format, feedback with or without a diff, plan change accepted or refused, finish without me), the wording left to the api stage.
- Plan scope → application code and tests only; specs, blueprint, changelog, handoff file and regenerated client are written outside the plan.
- Option order → ` --step-by-step` before ` --worktree`, both before ` --questions`.
- ` --iterate` with ` --step-by-step` → refused, the run stops (two loops on the person's word).
- Plugin version → CHANGELOG entry only, no `plugin.json` bump (the component's `land` command owns the version).
- Export shape → `run.stepByStep = {step, file, plan, at}` on the run of the mark, `plan` the plan file's JSON as is; absent on a run that never marked a step (runs without the mode unchanged).
- Bad plan file → missing, over 256 KB, not a JSON object with a `files` array, or no path: the mark is ignored, the last step and plan kept (the step and its plan never disagree).
- BR-97's states → no new session state: `stepByStep.wait` (`plan`, `file`, `change`) beside `turn-ended`, as « Review attendue » beside « Job done », read from the newest main run that marked a step (a turn answered aside keeps it), null while working, once done or archived; attention kind `step` keyed by run (« à traiter », « J'ai lu »); the push watch shows it « Attend ta réponse ».
- BR-97's queued message → the replies go through the reply alone: a step waits only once its turn ended, when a reply is taken (the queue is for a session at work).
- Routes → `GET /v1/sessions/{id}/step/file` (`content`, `hash` sha256, `base` at `HEAD` for a changed file, `seen` the version shown before), `POST …/step/validate` (`file: {path, hash, content?}` on a file), `…/step/feedback` (`text`, `file` with pending edits), `…/step/change` (`isAccepted`), `…/step/finish`, each with the `runId` shown; refusals `409 run_changed`, `step_not_waiting`, `step_file_not_current`, `step_file_changed`, `step_file_missing`, `step_file_outside`, `422 step_file_too_large` (512 KB), `step_edits_too_large`.
- A validation sent again once its edits are on disk (its reply failed) → taken: the hash is checked only when the disk differs from the content sent.
- « Formater à la validation » → its line only on a file validated with edits (a file the session wrote unchanged is already its lane's).
- Pending edits' diff → one unified hunk between the common head and tail, no context (shortcut, said in the code).
- « Depuis ta lecture » → the newest two versions shown of the newest 10 sessions in `app_settings`' `stepVersions` (shortcut).
- Replies' wording → `Step-by-step: plan validated…`, `file {n} validated ({path})…` (edits, format, next or last), `feedback on the plan|file {n} ({path}): « {text} »…`, `plan change accepted|refused…`, `finish without me…`; a run whose request opens with `Step-by-step:` is never the session's request.
- Editor settings → `seloOps.editor` `{theme: selo-ops|dark-plus|light-plus|monokai|github-dark|high-contrast, fontSize 11–20, tabSize project|2|4, isWordWrap, hasMinimap, diff side-by-side|inline, keys vscode|vim, isFormatOnValidate}`, saved whole, each stale value read as its own default.
- Web's step state → a shown state of its own, `awaiting-step` (« à traiter », ranked right after « Attend ta réponse », its desktop notice where « Attend ta réponse » is checked), labelled from `wait`; « Fermer » never archives it without a question.
- « reprend après ton retour » → the session works, its last mark a file, the current file still current with a feedback (shortcut: no field says it).
- Monaco → `monaco-editor/editor/editor.api` with every editor feature and tokenizer, JSON's mode alone, no language service (TypeScript's worker alone weighs 7 MB); monaco-vim's old `esm/vs/` imports aliased in `vite.config.ts`; `chunkSizeWarningLimit` 3000 for its lazy chunk.
- Editor wrapper → `shared/ui/CodeEditor` (lazy) over `MonacoEditor`: `path, value, original?, settings, isReadOnly?, label, onChange?`, a status bar (line and column, language, theme), a diff's original model at `original/{path}`.
- « Suivre Selo Ops » → Dark+ or Light+ as the header's look (`useRootTheme`); Monokai and GitHub Dark defined as theme data.
- Step view's place → the centre, in the thread's place, « Pas à pas » / « Fil » above it; « Finir sans moi » in the head's action line.
- Pending edits → `localStorage` per session, tied to the file's path and hash: a version the session rewrote drops them.
- Lines the person changed → each line added or changed, by the longest common lines between the common head and tail, marked through `CodeEditor`'s `marked`; « +a −r » the same way, both counted whole past 4 M cells.
- « Construction · … » → the ticket's steps' current « Construction » replaced (`TicketSteps`' `buildingLabel`); without a ticket, beside « Pas à pas ».
- Review fixes → the next file a reply names is the first not validated (a revised plan, a reopened file); the step routes' own 1.1 MB JSON bound, the file's UTF-8 bytes checked; the person's file written through a temporary file then renamed.
- Browser fixes → the lines the person changed by their longest common lines, each on its own; the diff's « Côte à côte » / « En ligne » in its tab bar, for this view only (« Différences » stays the default); below 640 px a step waiting hides the dock (« Fil » shows it); « Éditeur de code » applies on « Enregistrer » as every « Tout de suite » section (app FR-08, FR-10), its preview following the choices at once, said under « Aperçu »; a code editor holds « / », Z and Échap; « reprend après ton retour » shows « La session reprend le fichier {n} » whenever the current file has a feedback, the feedback quoted only when this browser sent it.
- Browser fixes, second round → below 640 px the step view scrolls with the detail's head (no inner scroll box), so the editor gets its own height; the step actions that send a reply (« Envoyer le retour », « Valider… », « Accepter » / « Refuser », « Finir sans moi ») are disabled with the reply's reason (`session` BR-54, « Mode CLI désactivé dans Réglages »…) under them.
- Demo → atelier-web's six step-by-step sessions (`api/src/seed/demo.steps.ts`), two real worktrees for the files, the read version seeded in `stepVersions`; api files in this web stage, demo data only.

## Stages
1. selo-flow — `feat(advanced-dev-mode): selo-flow — --step-by-step in pilot, fastlane and build: plan, one file per turn, step marks`
2. selo-feed — `feat(advanced-dev-mode): selo-feed — step marks and the dev plan in the export`
3. api — `feat(advanced-dev-mode): api — step-by-step states, validation with the person's edits, feedback, plan change, editor settings`
4. web — `feat(advanced-dev-mode): web — Dev pas à pas in Nouvelle session, list chip, Monaco editor, Réglages › Éditeur de code`
5. web — `feat(advanced-dev-mode): web — the step-by-step view: plan, file, diff, feedback, plan change, verification, phone`

## Tests
- selo-flow: pilot, fastlane, build skills carry `--step-by-step` (argument-hint, lane in the session, plan per stage); `ops.mjs step` accepted.
- selo-feed: each step mark sets the run's plan and step; a missing or malformed plan file keeps the last; a run without the mode unchanged.
- api: the three states and « à traiter », read; validate writes the current file then replies (with format line when on), refused on another file, a changed hash, a path out of the folder, an archived or working session; feedback with and without pending edits; plan change accept / refuse; « Finir sans moi »; versions diff; `--step-by-step` launch; editor settings defaults, bounds, stale value.
- web: the switch per choice and its flag in the command; the list chip; Réglages section saved; plan, file, diff, feedback version, plan change and end states; pending edits kept across a reload, cancelled.
- browser: the mockup's ten plates at 1280 px, the plan and a file at 360 px, editing then validating a file.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [x] Stage 4 — web
- [x] Stage 5 — web
- [x] Review
- [x] Browser test: two rounds at 1280 and 360 px on the demo, plan change accepted and refused; the last fixes (the phone's step view scrolling with the head, the step actions disabled while the session takes no reply) not run again in a browser
- [x] Spec merged
