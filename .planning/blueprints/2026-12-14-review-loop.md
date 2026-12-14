# « Review attendue » or « Terminé »: a review only when useful

Pages: `sessions-live`, `workbench` · Domain: `session`, `project`, `settings`, `app` · Components: `selo-flow`, `selo-feed`, `api`, `web`

Ticket #259, part 3 of 5. Needs `project-settings` (`SELO_REVIEW`, `SELO_CODE_REVIEW`, « Merge » and `settings` BR-30's landing loop). Plugin changes are proven by the plugin's tests, not live (sessions run webapp-factory's copy until the person's switch). Draft in the worktree `review-expected`: no squash, no landing registration, never pushed.

## Spec delta
- session + BR-83 — A run that ends with a done footer whose `Review:` line names `functional`, `code`, `functional+code` or `plan` is « Review attendue » until the person validates it or asks for corrections (BR-84); a footer with `Review: none`, or with no `Review:` line, is « Terminé »; the line's reason shows with either, so that every review says why it stops the person and every « Terminé » why it did not; the state the specs call « Job done » reads « Terminé » wherever Selo Ops shows it.
- session + BR-84 — « Valider et merger » records the review validated and starts the landing of its entry (`workbench` FR-11), « Valider » alone for a work with no entry; « Demander des corrections » sends the same session, as a reply, `/selo-flow:pilot fix {points checked, each line comment with its file:line, the free text} --review --worktree {worktree} --questions none`, so that the corrections are reviewed again,, the session « En cours » and its entry still held until its next footer; a plan's validation replies `/selo-flow:pilot {blueprint} --worktree {worktree} --questions none`, « Corriger le plan » `/selo-flow:blueprint revise {blueprint}: {text}`.
- session ~ BR-04 — « « À valider » (`researcher` BR-05) or « Arrêtée »; » → « « À valider » (`researcher` BR-05), « Review attendue » (BR-83) or « Arrêtée »; »
- project + BR-19 — A landing entry carries the review its work asks, as the plugin writes it (kind, reason, and its points: the choices taken without the person); while that review is neither validated nor `none`, the entry is « Retenu »: Selo Ops never lands it alone (`settings` BR-30) and « Tout merger » leaves it out (`workbench` FR-35).
- workbench + FR-69 — In « File de merge », a held entry (`project` BR-19) shows « Retenu : {raison} » in amber, its checkbox disabled, and « Relire », which opens its session's review in Sessions live.
- sessions-live + FR-188 — A session « Review attendue », or whose entry is « Retenu » (`project` BR-19) once its turn is over, shows in « Ce qui est attendu » its review: « Review attendue », its reason, « Plus tard », « {i} sur {n} » with « Suivante » to the next session in review; the tab « Ce qui change » (its points as checkboxes under « Coche ce que tu veux changer », then « Ce qui change pour l'utilisateur », its changelog entry) and, when the kind holds `code`, the tab « Le code » (the work's diff as FR-51 draws it, a changed line taking a comment of the person, « Modifier », « Retirer »); without that tab, « Voir les {n} fichiers » opens FR-56; then « Valider et merger » and « Demander des corrections ({n} commentaires) » (`session` BR-84).
- sessions-live + FR-189 — « Demander des corrections » opens its window over the review: the points checked, the line comments, a free text, « Envoyer » and « Annuler »; the review that comes back after it reads « 2e passage » (and so on), « Corrigé » listing what changed, and « Le code » « +{a} −{b} depuis ta review ».
- sessions-live + FR-190 — A plan's review (`Review: plan`) reads « plan à relire, aucun code écrit », the blueprint's Business decisions as written and its stages, with « Valider et lancer le build » and « Corriger le plan » (`session` BR-84).
- sessions-live + FR-191 — A « Terminé » session's detail says « Pourquoi pas de review : {raison} », the reason of its footer (`session` BR-83).
- sessions-live + FR-192 — A parent whose sub-session is « Review attendue » shows « {n} review » on its card; the sub-session notifies by itself (`app` FR-36).
- sessions-live + FR-193 — « Nouvelle session » offers « À relire » (`--review`: a functional review even with no signal) and « Relire le code » (`--code-review`: a code review even when not judged risky), off at each opening.
- sessions-live ~ FR-10 — « « Bloquée au démarrage » and « À valider » (`researcher` BR-05) » → « « Bloquée au démarrage », « À valider » (`researcher` BR-05) and « Review attendue » (`session` BR-83) »
- app ~ FR-36 — « then « Tour terminé » and « Job done », none checked by default » → « then « Review attendue » (`session` BR-83), checked by default, then « Tour terminé » and « Terminé », none checked by default »
- app + FR-40 — A review still waiting raises one more notification, centre and push only, once, the first time another « Prêt » entry of its project waits while its own entry is held (`project` BR-19).
- settings ~ BR-17 — « « Job done » (a session whose job is done) » → « « Review attendue » (a session whose work waits for a review, `session` BR-83) »
- app ~ FR-32 — « « Job done » and « Arrêtée ou bloquée », each with its switch » → « « Review attendue » and « Arrêtée ou bloquée », each with its switch »
- session ~ BR-40 — « a child whose worktree still has its landing entry » → « a child whose review waits (BR-83), or whose worktree still has its landing entry »

## Mockup
[Sections 2, 5 and 9: the loop, who notifies, the review plates (« Ce qui change », « Le code », the plan, the corrections, the merge queue, the notification)](../mockups/2026-12-13-review-expected.html#ecrans)

## Business decisions
- Who decides a review is useful → fixed signals for « Ce qui change » (a choice taken without the person, a review finding left open, a browser-test gap, a plan to read, « À relire », `SELO_REVIEW=always`); the model's judgement for « Le code » under « Si utile » (a migration, rights or security, data deleted, an API contract changed, a very large change), always under « Toujours » or « Relire le code », never under « Non » or « Possible sans bloquer » (mockup 3a, 2a).
- Never systematic → « Si utile » by default; nothing to show: no review, no notification, the work merges under « Merge : Seul ».
- Corrections → back to the same session in its worktree, verified again, then a new review; an unanswered review waits without merging, one reminder only (D1, G1).
- « Job done » → « Terminé », notifying nobody by default and with no sound; « Review attendue » checked by default, with the sound of « Attend ta réponse » (C1).
- A plan stopped for its choices (`rules-orchestrator.md`, a new UX feature) → « Review attendue · plan », no longer « Job done » (A1).

## Technical defaults
- Footer → one line after the commit lines, `Review: {none|functional|code|functional+code|plan} — {reason, language.chat}`; readers first: `project-settings` already made `footer.mjs` and `markdownShapes.ts` ignore an unknown line, a version earlier; here they parse `Review:`; the export keeps phase `job-done` and adds the run's `review`, so an older Selo Ops shows it done.
- Points → `landing.mjs add --review "{line}" --review-point "{text}"…` stored on the entry, re-registered on each re-squash; `land` itself unchanged: the hold is Selo Ops'.
- Plugin triage → a step of `rules.md` « Every lane ends the same way », after the suites and the browser test, reading `settings.mjs`; `--review` and `--code-review` options on `pilot`, `fastlane`, `build` (their `argument-hint`); `rules-ops.md` footer and Selo Ops paragraph; fragments `changelog.d/review-loop.md` in both plugins.
- Line comments → Selo Ops' own data, per session, cleared once sent.

### Decided during build
- Forced functional review's option → ` --review` on `pilot` (as FR-193 sends it), passed to `fastlane` and `build` as ` --force-review` (their ` --review {findings | none}` already carries a finish run's findings); ` --code-review` everywhere (departure from the Technical default « `--review` … on `pilot`, `fastlane`, `build` »).
- Citations → `settings` BR-25 (the landing loop) is BR-30 since `project-settings`; that loop starts on an explicit `SELO_MERGE=auto` only, never `SELO_MODE` alone.
- Landing entry's review → stored parsed, `review: {kind, reason, points}` (`null` never given); a new `--review` replaces the old with its points, none kept on a re-register without the flag (`resync`); an unknown kind or a `--review-point` without `--review` exits 2. Stage 3's api reads that shape.
- Review points → the business choices taken without the person only (`project` BR-19); open findings and browser gaps are named in the reason.
- Footer order → `Review:` right after the commit lines, before `Changelog:` and `Next:`.
- Export's review → each run carries `review: {kind, reason} | null` beside `recap` (not inside it), from its done footer's first `Review:` line of a known kind, `reason` null when the line has none; null in every other phase; an unknown kind is an ignored line, the footer kept. Stage 3's api reads that shape.
- Triage's place → a paragraph « The triage » under « Every lane ends the same way » in `rules.md`; `build` runs it at step 13 before the merge, `fastlane` after step 9; an autonomous step's report gives the line verbatim for `pilot`'s footer.
- Review state (api) → the raw state stays `job-done`; the session carries `review` (`{kind, reason, points, isValidated, pass, reviewedSha}`, on « Job done » only) and « Review attendue » is a shown state, `awaiting-review`, as `to-validate` is, so that every rule keyed on « Job done » (replies, ends, archives, events) holds; `landingEntry.isHeld` beside it.
- Reviews data → one `app_settings` row `reviews` (validations by run and by entry commit, passes with the commit reviewed, line comments, reminders), no table; shortcut: the newest 500 validations and reminders kept.
- Hold → `409 landing_held` in the land service's one check (« Merger », a train, the dev agent's `land`); Selo Ops' own landing skips a held entry, so that a newer one still lands; a validation records the entry's commit, so that a re-squash after corrections is held again.
- A child whose review waits → never archived on its consultation (`session` ~BR-40), so that a plan's review, with no entry, stays listed.
- A validation whose landing is refused → validated all the same, the refusal's code returned; the entry is no longer held, « Merger » or Selo Ops' own landing takes it.
- Corrections' reply → one line, the items joined by « ; », a line comment as `{file}:{line} — {text}`; ` --worktree` left out outside a worktree.
- FR-40's reminder → only for a review already waiting at the watch's previous read, where its project's choice checks « Review attendue »; shortcut: the other « Prêt » entries are those of the listed sessions.
- Notify default → a choice never saved reads « Review attendue » alone; one saved before it gets « Review attendue » added once, to « Par défaut » and each « Personnalisé » project (« Aucune » left), then the person's saves decide (C1).
- « +{a} −{b} depuis ta review » → the session's files summary takes `since` (`reviewedSha`), the recorded commits after it only; one not recorded (rewritten) gives them all.
- A run validated whose entry a resync held again (new commit, review kept) → validated again, so that no held entry is left with no way out; the passes end with a validation.
- Sounds → the event `done` renamed `review`, on with « Alerte » by default (C1); a row saved before reads its `done` as it.
- BR-04 « à traiter » → counted by the web (`sessionView.ts`), stage 4; the api serves `review`.
- Citations → the Tests line's « BR-25 loop » is `settings` BR-30; the code cites the delta's provisional ids (BR-83, BR-84, FR-188 to FR-193, FR-69), renamed at the merge (spec-check today: BR-87, BR-88, FR-202 to FR-207, FR-71).
- « Review attendue » (web) → `stateOf` derives it as the api does, bucket « à traiter » between « À valider » and « Bloquée au démarrage »; `isFinished` keeps it out of the archives without a question (`session` BR-07); every « Job done » label reads « Terminé ».
- Sounds (web) → the event `review` rings after « Attend ta réponse » and before « Arrêtée ou bloquée »; a « Terminé » rings nothing.
- « Plus tard » → folds the dock (its remembered fold); the review stays « à traiter ».
- « Ce qui change pour l'utilisateur » → the changelog entry of the work's landing entry, as the « Récap » card reads it (`project` BR-11), else the run's recap.
- « Corrigé » (FR-189) → a later pass shows its run's recap: the api carries no list of what changed.
- « Le code » → its files, then the diff of the one picked, « Unifié » at every width; « Côte à côte » stays in FR-56's window (shortcut: no side-by-side in the review, add it if the person asks). A comment goes on a changed line, numbered in the new file, else in the old one.
- FR-193 → offered where the command is `/selo-flow:pilot` (the three pilot cards of « Simple », « Confier à l'agent » and « Laisser selo choisir »), never on a direct fastlane or build.
- FR-192 → on the parent's card, beside its fold; the list's rows show each child's own state.
- FR-69 → a held entry's « Lancer le merge » hidden, its checkbox disabled, « Tout merger » shown only while a free entry waits; « Relire » opens its session.
- A held entry (review) → validated and corrected whatever its session's run says (a reply after the footer, a later footer with no Review line, a stopped session): the session's `landingEntry` carries its `sha` and `review`, the panel shows while the review waits or the entry is held, its review the entry's when the run has none, a correction replying on the current run; never while the session works (a corrections pass re-squashes under it), its turn over (`job-done`, `turn-ended`, `stopped`); a validation names the entry's `sha` shown, `409 entry_changed` once re-registered (review findings 1, 8).
- Corrections' reply → ends with ` --review` before ` --worktree`, and the plugin's triage reads it as a functional signal: a corrections pass is reviewed again, never landed unseen (finding 2).
- Line comments → keyed on file, side (`new`, else `old` for a removed line) and line; a removed line's reads `{file}:{line} (removed line)` in the reply; one stored before reads `new` (finding 5).
- « depuis ta review » → the reviewed commit's tree against the working tree (each pass re-squashes a worktree's branch); a commit not recorded or gone reads unavailable, the label hidden (finding 7; replaces the decision above).
- Demo → returns-label is a real worktree of atelier-web with its commit, so that « Le code » shows its diff.
- Review in the dock (web) → it folds « Répondre » to its line and keeps « Valider et merger » and « Demander des corrections » under its points, at its bottom while it scrolls, on an opaque ground; below 640 px it takes the centre (the thread yields) and its answers go one per line, as the mockup's phone plate; its reason shows once (the dock's head for a review waiting, the panel for a held entry's); a plan's blueprint found by its file name (browser gaps 1 to 3).

## Stages
1. selo-flow — `feat(review-loop): selo-flow — triage at the end of a work, Review line in the footer and on the landing entry`
2. selo-feed — `feat(review-loop): selo-feed — footer and export read the Review line`
3. api — `feat(review-loop): api — Review attendue, held entries, validation and corrections, notifications`
4. web — `feat(review-loop): web — review panel, code tab with line comments, corrections, merge queue hold`

## Tests
- selo-flow: `landing.test.mjs` (review and points stored, kept on re-register); `settings.test.mjs` unchanged; `rules.test.mjs` if it checks option lists.
- selo-feed: `footer-cases`: a footer with `Review:` (each kind) done, its kind and reason read; the export's `review`.
- api: BR-83 states from the run's review; BR-04 « à traiter »; BR-19 hold vs BR-30 loop and train; BR-84 validation, corrections reply text, plan replies, a second pass; FR-40 reminder once; default notification states; sounds' event renamed, an old saved « Job done » switch read for it.
- web: `markdownShapes` mirror on the same cases; review view helpers (tabs per kind, counts, « {i} sur {n} »).
- browser: a session in review at 1280 px (both tabs, a line comment, corrections sent) and 360 px (Unifié only); a held entry in « File de merge »; a « Terminé » detail with its reason.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [x] Stage 4 — web
- [x] Review
- [ ] Browser test
- [ ] Spec merged
