# Where a work stands, and which branch goes where

Pages: `sessions-live`, `workbench` · Domain: `session`, `ticket`, `settings` · Components: `selo-flow`, `api`, `web`

Ticket #259, part 4 of 5. Needs `project-settings` (`SELO_TARGET`) and `review-loop` (« Review attendue », the held entry). The target-branch setting is generic: the mockup's reading « Featuser Daniel » = Kookiz's `feat/user/daniel` is unconfirmed and changes nothing here. Draft in the worktree `review-expected`: no squash, no landing registration, never pushed.

## Spec delta
- session + BR-89 — A work's track is seven steps: « Demandé » (launched), « Cadré » (its questions answered, its blueprint committed), « Construit » (its code committed), « Vérifié » (its review, suites and browser test run, as the export's steps give them), « En review · {fonctionnelle | code | fonctionnelle et code | plan} » or « Sans review » struck through (BR-87), « Mergé dans {branche cible} » (BR-63), « Réflexion »; a step with no event of its own is done once a later one is; while the work runs its corrections after a review, its review step reads « Corrections · {kind} », waiting on nobody.
- session + BR-90 — A work's branches are its worktree's branch, its target branch (`settings` BR-27, or the one its launch chose) and the project's base branch, read « travail → cible → base », « travail → base » when the target is the base, the work's own branch left out once its worktree is removed; the work branches from its target and lands on it, the first arrow reading « Selo Ops merge, après ta review » until its merge; Selo Ops never moves a target onto the base, the last arrow reading « toi, plus tard » before its merge and « pas encore » after it.
- settings + BR-31 — A work lands on its target branch only from a checkout of the project that holds that branch; with none, its landing is refused with « Aucun dossier de {projet} n'a {branche} d'extraite. », so that Selo Ops never switches the person's checkout.
- ticket ~ BR-07 — « « Prêt à merger » while a landing entry (`project` BR-07) holding its work (BR-18) waits, « Échec », « Orphelin », « Merge interrompu » and « Déjà mergé » (`project` BR-17) included, « Livré » once its work is in the changelog (`project` BR-11's link) » → « « En review » while its work's session (for an orchestrator's ticket, one of its children, BR-24) is « Review attendue » (`session` BR-87) or its entry is held (`project` BR-19), « Prêt à merger » while a landing entry (`project` BR-07) holding its work (BR-18) waits, « Échec », « Orphelin », « Merge interrompu » and « Déjà mergé » (`project` BR-17) included, « Livré » once its work is in the changelog (`project` BR-11's link) or, for a target other than the base, once landed on it (`session` BR-90) »
- workbench ~ FR-42 — « in six columns, « À trier », « Accepté », « En cours », « Prêt à merger », « Livré » and « Archivé » » → « in seven columns, « À trier », « Accepté », « En cours », « En review », « Prêt à merger », « Livré » and « Archivé » »
- workbench ~ FR-48 — « the track of its first five statuses » → « its work's track and branches (`session` BR-89, BR-90), and, while « En review », the review's reason with « Ouvrir la review » and « Ouvrir la session »; « Livré » with no review, why none was asked and « Voir les fichiers » »
- workbench + FR-72 — A card's second line says where its work stands: « En review » its kind and reason in amber, « Prêt à merger » « part seul » under « Merge : Seul » (`settings` BR-30) while its entry is « Prêt », « Livré » « dans {branche cible} ».
- sessions-live + FR-208 — Under a session detail's head, its work's track (`session` BR-89), done steps checked, the current one marked, and its branches (`session` BR-90), the target in its own tint; below 640 px the track keeps the step before the current one, the current one and the next, and while a review waits the head keeps its title, its state and that track on one line, so that the review's points read whole above its answers.
- sessions-live + FR-209 — A session's row and compact row show its work's current step only, in its state's colour: « En review · code : {raison} », « Mergé dans {branche} · sans review : {raison} », « Réflexion · {n} blocages », « En cours · {étape} ».
- sessions-live + FR-210 — A project block's header (FR-12) shows « → {branche cible} » after its preset, and under its rows « {n} terminées sans toi aujourd'hui » with « Voir », listing the works « Terminé » with no review since midnight.
- sessions-live + FR-211 — « Nouvelle session » offers « Branche cible », the project's target first, its base branch, then « Autre… », a branch name typed, for this launch only (`--target {branche}`).

## Mockup
[Section 7, the track and the branches; plates « La liste », « Un ticket livré », « Le tableau et le détail d'un ticket en review »](../mockups/2026-12-13-review-expected.html#etat)

## Business decisions
- Where a work merges → a target branch per project in the person's settings (default the base), changeable at launch (mockup 8a); the target → base step stays the person's, outside Selo Ops.
- « En review » column → between « En cours » and « Prêt à merger »; « Livré » says into which branch (mockup 9a).
- No target checkout → refused with its reason, never a checkout switched behind the person's back.

## Technical defaults
- Plugin → `pilot … --target {branch}` (else `settings.mjs` `target`, else `baseBranch`) creates the worktree from `refs/heads/{target}`, syncs and squashes on it, `landing.mjs add --base {target}`; `landing.mjs land` already refuses outside the checkout of the entry's base, so Selo Ops launches the landing in the project's checkout holding the target (BR-31); `rules-worktree.md` and `rules-landing.md` name the target where they say `baseBranch` for a work's branch; fragment `plugins/selo-flow/changelog.d/branch-track.md` (`minor`).
- Ticket status → a new `in_review` between `in_progress` and `ready`, derived, never dragged to.
- Track steps → from the export's run steps and marks, the review of `review-loop`, the landing entry and BR-63; « Réflexion » shows « rien » until `reflection` fills it.
- selo-ops itself → its own `land.mjs` steps (bump, rebuild) run only for landings on `main`; a target other than `main` here gets no version.

### Decided during build
- Ids written before `project-settings` and `review-loop` were built → renumbered on the specs as they are, checked with `spec-check --merge` (all `ok`): `session` + BR-85/86 → BR-89/90, `settings` + BR-26 → BR-31, `workbench` + FR-70 → FR-72, `sessions-live` + FR-194..197 → FR-208..211; cites `settings` BR-22 (the target) → BR-27, BR-25 (« Merge : Seul ») → BR-30, `session` BR-83 (« Review attendue ») → BR-87 (stage 1).
- Where a work's target lives once launched → on its worktree's branch, `git config branch.{branch}.seloTarget {target}`, written at the worktree's creation, read by every later step and session (none: the base branch); only `pilot` takes ` --target`, the lanes read the branch (a launch-only choice survives a resume; stage 2 reads the same key for the branch chain, BR-90) (stage 1).
- A target other than the base → `pilot` adds ` --worktree`; the worktree is made by `git worktree add … refs/heads/{target}` (the session's worktree tool branches from the base only), then entered by its path (stage 1).
- A checkout holding the person's target (the one that lands its works, BR-31) → commits as on the base branch, not as a worktree (stage 1).
- The components' `land` commands (the plugin version bump) → run by `landing.mjs land` only for an entry on the manifest's base branch: no version on a target; limit: a plugin fragment reaching the base through the person's merge is folded by hand (a `shortcut:` in `landing.mjs`) (stage 1).
- BR-31's French refusal → Selo Ops' (stage 2); the plugin keeps `landing.mjs`'s own `run from the checkout of {branch}` (stage 1).
- The branch an entry lands on → for its stall and its files, its branch's `seloTarget`, else the project's base today, else the entry's own `baseBranch` (an entry written before a change of base, `project` BR-15); for BR-31's checkout, the entry's own `baseBranch`, the only one `landing.mjs land` accepts (a train refused `landing_targets_differ` across branches) (stage 2).
- BR-31's checkout → the project's checkout whose `HEAD` (or a worktree's) names that branch, read by plain fs, no git process on the 10 s tick; none: `409 target_not_checked_out`; Selo Ops' own landing skips that entry and tries the next (stage 2).
- A landing on a target → its request names the target and never runs the project's `land.mjs` (stage 2).
- After a landing the branch and its config are gone → the target is kept on the landing's row (`session_landings.base_branch`, from the entry), read by the track's « Mergé dans », the landed commits and the ticket's « Livré » on a target (`landed.branch`) (stage 2).
- `--target` in a launch → checked as a branch name wherever it sits in the command (the settings' rule), else `400` (stage 2).
- Track and branch chain → computed by the api on each session row (`track`: the step reached and the merge; `branches`: work, target, base), the branch's target read from `.git/config` by fs; « Réflexion » never reached yet (stage 2).
- `in_review` → never stored nor set by hand (`PATCH` refuses it); the board derives it from the ticket's session as it derives « Prêt » (stage 2).
- The board's « En review » → after the person's status and « Livré », before « Prêt »: its session's review waiting (`isReviewWaiting`) or its entry held; an unclaimed held entry's own card too; the status menu and the drag never offer it (stage 3).
- The track's current step → the one after `reached`, « Mergé dans » itself once reached; amber only for a review waiting, `--working` otherwise, `--done` once merged; « Réflexion : rien » after a merge (stage 3).
- The target branch's tint → its own jade token `--branch-target` (light and dark), not the mockup's mint (`--accent` is reserved); the block header's « → {base} » stays neutral (stage 3).
- « Branche cible » → only where `--review` is offered (the pilot's launches); the project's own target sends no option; the pilot's options order: `--review`, `--code-review`, `--target`, `--worktree`, so `--worktree` moved after the review options; « Autre… » blocks the launch until `isBranchName` holds; another project in « Dans » resets it (stage 3).
- A row's line (FR-209) → a review waiting reads « En review · {kind} : {raison} », a merge « Mergé dans {branche} » over the next action, a run « En cours · {étape} »; « Réflexion · {n} blocages » waits for `reflection` (stage 3).
- A ticket's detail → the old status track gives way to its work's track (its session from the export, `sessionId` else its entry's); « Ouvrir la review » and « Ouvrir la session » both open the session in Sessions live, where its review leads the dock (stage 3).
- « {n} terminées sans toi aujourd'hui » → the project's sessions « Terminé » with a review of kind `none` updated since local midnight; « Voir » unfolds them as links to their sessions (stage 3).
- BR-31's refusal → worded by the web from its code with the project's name and the entry's `baseBranch` (stage 3).
- `api/test/push/push.ending.test.ts`'s fixture left by `review-loop` (`isHeld`, `sha`, `review`) → filled in this stage, so the api type-checks (stage 3).
- A ticket « Livré » on a target → from the landing rows (`session_landings`, their `base_branch` other than the base) whose entry file is gone, as `landingWorksOf` reads a merge; no sessions list on the tickets' read; `at` the landing's launch (`linkedAt`), the landing commit's time not read (review).
- « Construit » → a code commit or a `tests`/`code` mark of a lane other than `blueprint`; a `docs(` commit (the blueprint's, a mockup, a bootstrap) and a `commit` mark alone never count (review).
- An entry whose `baseBranch` is no branch name → `409 landing_branch_invalid` before its checkout is looked for; Selo Ops' own landing skips it for the next one, as an unchecked-out target (review).
- `list_tickets`' `status` → the stored statuses only, `in_review` refused `400` (review).
- The plugin's branch check → `settings.mjs check-branch {name}`, exit 1 with its reason; `landing.mjs add` refuses such a `--base` (review).
- A lane off `pilot` on the base branch with another `target` → adds ` --worktree` itself (review).
- The review step's amber → only its review waiting or its entry held; a session working after a review given is on its corrections: « Corrections · {kind} » in `--working` (review, browser test).
- An orchestrator's ticket « En review » → while one of its children (`parentId`) waits on its review, its review shown, its detail's track and « Ouvrir la review » that child's (review open point).
- « {n} terminées sans toi aujourd'hui » → neither archived, closed, nor a session with no track (review).
- A phone's detail while a review waits → its head keeps the title row, the state row and the track's short form on one line, no branches, no meta; the review's answers after its points, not sticky (browser test).
- The train's merged line → « Mergé dans {branche} », the work's merged branch, else the landing checkout's branch (browser test).
- A removed worktree (`worktreeState` `removed`) → no work branch in its chain, whatever its project file says (browser test).
- « part seul » → only on an entry « Prêt » (browser test).
- The board's columns → a readable minimum (180 px), the board scrolling sideways inside its own area, never the page; cards never wider than their column (browser test, second round: shrunk columns spilled their cards).
- The ticket detail → one column as wide as its pane; the branch chain and the head's buttons wrap in it, a label and its branch as one (browser test).
- The delivered ticket's « Voir les fichiers » in the demo → not seeded: the demo's tour-notes commit is a fixed sha harbor-mobile's demo repository lacks, and a real commit on its target would thread through every seeded session (left).
- The delivered ticket → « Pourquoi pas de review : {raison} » from its work's review of kind `none`, « Voir les fichiers » opening its landed commit's files in the explorer (mockup).

## Stages
1. selo-flow — `feat(branch-track): selo-flow — a work branches from and lands on its target branch`
2. api — `feat(branch-track): api — work track, branch chain, target checkout, ticket En review`
3. web — `feat(branch-track): web — track and branches on session and ticket, list steps, En review column`

## Tests
- selo-flow: `landing.test.mjs`: an entry on a target branch, landed from a checkout holding it, refused from one that does not; worktree created from the target in `run`/pilot fixtures where testable.
- api: each track step from fixture runs, a fastlane with no blueprint, « Sans review »; branch chain with target = base and ≠ base; BR-31 refusal; ticket `in_review` set and cleared, « Livré » on a target.
- web: track helpers (current step, phone cut), row labels, board's seven columns and phone chips.
- browser: Sessions live list and detail at 1280 and 360 px; Dashboard Projet board with « En review » and a ticket's detail; « Nouvelle session » « Branche cible ».

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — api
- [x] Stage 3 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
