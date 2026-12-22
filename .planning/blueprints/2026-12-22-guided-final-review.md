# Guided final review: the person reads the code file by file before the commit

Pages: `sessions-live` · Domain: `session` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`, `web`

The session develops and tests alone, with no plan to validate; before the commit, the person goes through the code file by file in Selo Ops: validate, edit, comment. Replaces « Dev pas à pas » (#273), which goes. Ticket #298.

## Spec delta
- session ~ BR-04 — « … « Plan à valider », « Fichier à valider », « Changement de plan à valider » (BR-97) or « Arrêtée »; … » → « … « Code à relire » (BR-97) or « Arrêtée »; … »
- session ~ BR-96 — « A session launched with « Dev pas à pas » (`--step-by-step`) announces, … nor changes the plan without asking. » → « A session launched with « Relecture guidée » (`--guided-review`) develops, tests and is reviewed as its lane does, with no plan to validate and nothing committed, then, before its commit, ends its turn on its guided review: the application code and tests its work created, changed or deleted, in the order of the project's components and layers, each component's tests after its code, each file with what changed in it; a build has one guided review for all its stages, and a work with no such file none. »
- session ~ BR-97 — « A step-by-step session whose turn ended on its plan, … so that it moves on only on the person's word. » → « A session whose turn ended on its guided review (BR-96) is « Code à relire », and counts as « Attend ta réponse » wherever a state that asks for the person counts (BR-61, `settings` BR-17); a file validated or a comment written is kept by Selo Ops, on any device, and sends nothing: only « Envoyer les retours », « Terminer la relecture » and « Finir sans moi » reach the session, as a reply (BR-28), so that the person reads at their pace and the session commits only on their word. »
- session ~ BR-98 — « The person's edits to a file reach it only on « Valider » of that file: … the file left unwritten. » → « The person's edits to a file reach it only on « Valider » of that file: Selo Ops writes them in the session's folder, refused when the file is not one of its guided review or changed on disk since it was shown; the session keeps them as they are, and « Terminer la relecture » names the files edited, for it to format them with the project's own formatter when « Formater à la validation » is on (`settings` BR-36), a project with none leaving them as is, and to test them again; a comment sent with edits pending carries them as a diff for the session to keep, the file left unwritten. »
- session ~ BR-99 — « The person changes the plan through a feedback, … never fixed alone. » → « « Envoyer les retours » sends every comment waiting at once: the session changes the code, tests it again and comes back on its guided review, its files listed again; a file is validated only as the person read it, so that one whose content changed since, by a comment on another file or by a fix, is to read again, and one unchanged stays validated. »
- session ~ BR-100 — « Once its last file is validated, … the mode is never turned on after the launch. » → « « Terminer la relecture », possible once every file is validated and no comment waits, lets the session go on to its commit as its lane does, after testing again what the person edited; a test that then fails is never fixed alone: the fix is proposed in the code and its files come back to read; « Finir sans moi » lets it finish without the files left being read, the comments not sent dropped. »
- sessions-live ~ FR-223 — « « Dev pas à pas », a switch with `--step-by-step` … nor « Changer quelque chose » while « Itérer » is on. » → « « Relecture guidée », a switch with `--guided-review` and « pour cette session » beside it, under « Nouveau worktree » for « Simple »'s three pilot cards and, in « Avancé », for « Laisser selo choisir la voie », « Changer quelque chose » (« Itérer » on included) and « Construire un blueprint », off at each window and never remembered (FR-49), puts `--guided-review` in the foot's command before `--worktree` and `--questions`, and the launch recap (FR-61) then shows « Relecture guidée » and « La session développe et teste seule. Avant le commit, tu relis le code fichier par fichier. »; no other choice offers it. »
- sessions-live ~ FR-224 — « A step-by-step session's detail (`session` BR-96) … « Valider le plan et commencer ». » → « A session's guided review (`session` BR-96) takes the thread's place in its detail, « Relecture » and « Fil » switching between them, with « Construction · relecture » as its step (FR-215); it opens on the first file to read, under what the session tested (« Tests », « Navigateur », each with its result), and the person goes to any file in any order. »
- sessions-live ~ FR-225 — « On a file, the detail shows its progress … until validated or cancelled. » → « The guided review shows its progress (« {v} validés · {c} commentés · {r} à relire »), its files as a rail grouped by component, each with its state (« Validé », « · modifié par toi », « Commenté », « À relire », « Changé depuis ta lecture »), then the file's path, « Nouveau », « Modifié » or « Supprimé », the session's line on it and an editor as VS Code's: colours of the file's language, search, multi-cursor, folding, usual keys, a status bar (line and column, language, theme), the lines the person changed marked with their count; then « Un retour sur ce fichier ? » with « Garder le retour », « Retirer le retour » once kept, « Annuler mes modifications » and « Valider et passer au suivant », which keeps a comment written too; pending edits stay in this browser until validated, sent or cancelled, « Reprendre mes modifications » or « Les abandonner » asked when the file changed since; a deleted file is read-only, and one that is no text or over 512 KB is validated without its content. »
- sessions-live ~ FR-226 — « … the file as last committed on the left, … after a feedback, « La session reprend le fichier {n} » shows the feedback until « Version {k} à valider » comes back, opening on « Depuis ta lecture · +{a} −{r} ». » → « … the file as it was before the work on the left, … a file that changed since the person validated or commented it opens on « Depuis ta lecture · +{a} −{r} », with their comment and the session's answer above it. »
- sessions-live - FR-227 — « A plan change the session asks shows … asks « Laisser la session finir seule ? » first. »
- sessions-live ~ FR-228 — « Once every file is validated, the detail shows « Vérification », … while it rewrites it. » → « At the foot of the guided review, « Envoyer {n} retours » shows from the first comment kept, and « Terminer la relecture » is enabled once every file is validated and no comment nor pending edit of this browser waits, why it is not said under it; « Finir sans moi », in the header, asks « Laisser la session finir seule ? » first; while the session works on the comments, the files stay readable and « La session reprend tes retours » lists them, no button acting; in the list, the row and the card carry « Relecture · {v}/{N} » and, meanwhile, « reprend tes retours ». »
- sessions-live ~ FR-229 — « Below 640 px, the plan folds into the progress bar and « Voir le plan · {N} fichiers », … » → « Below 640 px, the rail folds into the progress bar and « Voir les fichiers · {N} », … »

## Business decisions
- Name → « Relecture guidée », `--guided-review`; `--step-by-step` is gone with no alias: a prompt that still carries it stops before any code and gives the same prompt with `--guided-review` (ignored, it would commit code the person meant to read).
- Where it sits → last before the commit, after selo's reviewer, the full suites, the browser test and their fixes, so the person reads the final code once; on « Terminer la relecture » a build commits, a fastlane on `baseBranch` still asks its commit yes under `SELO_MODE=manual`.
- Validations and comments → kept by Selo Ops without a turn of the session, comments sent together (one wait instead of one per file); a file reopens when its content changed, never otherwise.
- Several stages → one review of the whole work, so `--guided-review` implies `--single-commit`, on `baseBranch` and in a worktree (there, before the squash and the landing's registration).
- Sessions of the old mode → read as ordinary sessions after the update (« Tour terminé », their thread, « Répondre »), old marks ignored; one still open is finished by hand (« finish without me » as a reply).

## Technical defaults
- Protocol → `reference/rules-guided-review.md` replaces `rules-step-by-step.md`; the list is JSON outside the repository, `{git-common-dir}/selo/guided-reviews/{name}.json` (`lane`, `base`, `checks`, `files` with path, former path, component, test, kind, line, answer); mark `ops.mjs guided-review {open|done} "{file}"`; the turn ends on the mark then its `Status:` line, never a question nor a footer.
- `base` → the commit before the work's first code commit, else `HEAD`, so stages committed before the option was given are read too; only a commit hash is accepted.
- Replies → messages opening with `Guided review:`, never the session's request; the person's own words typed in the thread (a comment, « c'est bon ») count the same.
- After comments → build, lint and targeted tests of what changed; after « Terminer la relecture » with edits or comments → also the full suites of the components changed, and the browser scenarios touched when a front changed; selo's reviewer never runs again.
- Autonomous pilot → subagents as without the mode; the last one (fastlane, or the build's finish run) stops before the delta's merge and the commit, its list written; the orchestrator marks and ends its turn in the main session, passes each reply word for word to that subagent (SendMessage, else a fresh finish run), reads no code itself.
- Interactive pilot → a blueprint stops at its commit as usual, its `Next:` prompt carrying ` --guided-review` (the special chaining of the build goes); `blueprint`, `mockup`, `review`, `grill`, `try`, `land` never take the option; `--iterate` does: the loop, then the review.
- A landing's sync after the review → as the lane does, not reviewed again.
- Export → selo-feed sets `run.guidedReview` (`step`, `file`, `list`, `at`) on the run that marks, a missing, malformed or over 256 KB list keeping the last; `step` marks and `stepByStep` are dropped, the api ignoring the field in stored exports; the title parser still strips `--step-by-step` from old requests.
- State → `guidedReview` replaces `stepByStep` on the session, `isWaiting` once the turn ended on the open review; attention kind and shown state renamed with it, same rank, push and sound.
- Kept reading → a table, one row per session and file (content hash, content read, validated, edited, comment), so « Depuis ta lecture » and another device read it; removed on `done` or once the session is archived; the same migration deletes the old `stepVersions` value.
- Routes → `/v1/sessions/{id}/guided-review` replaces `/step`: read a file, validate it (hash shown, content when edited), keep or drop its comment, send the comments, finish, finish without the person; the refusals of the old routes kept, plus one while files or comments are left; comments past the reply's 20,000 characters refused.
- Web → the step view's editor, diff and pending edits reused under the new name; the plan and plan-change screens, their texts and the demo's plan sessions deleted.

### Decided during build
- List shape → `checks` is `{ tests, browser }`, each `{ ok, line }`, `browser` null when not run; a file's `from` is the former path, `kind` `new`, `changed` or `deleted` (a rename is `changed`), `component` null outside every component, listed last (stages 2 and 3 read it as `rules-guided-review.md` says)
- Not listed → the specs, blueprint, mockup, changelog, handoff file, regenerated client and lock files (written by tools or read elsewhere)
- `open` marked again by every turn that leaves the review open, a side question's included → the export's current run always carries it
- In an autonomous pilot, `done` is marked by the orchestrator once the subagent finished → a subagent's mark would sit on its own run
- `--until-blueprint` or a stop at the blueprint → the option goes on the `Next:` prompt, not ignored
- A comment on a validated file → both kept: the file counts as commented until the comment is sent or dropped, then validated again if unchanged (a comment is never lost by « Valider », and « no comment waits » is a condition of its own)
- « Finir sans moi » after edits → its reply names the files edited too, so that the session keeps them; no format line (`settings` BR-36 speaks of « Terminer la relecture » only)
- A file edited once → named at « Terminer la relecture » whatever the later rounds (its edits are still in it)
- A comment's pending edits → kept with it as a diff when it is kept, refused at sending when the file changed on disk since (a comment kept on one device is sent whole from another)
- `guidedReview` on the session → null once `done` or archived, no `step` served (nothing reads a review that is over); `isResuming` from comments sent after the last mark
- A `base` that is no full commit hash → read as none, the review kept: the files show with nothing before them (dropping the review would leave the person without it)
- A former version that is no text or over 512 KB → `base` null, the file still validated
- « Valider » with a comment written and not kept → the comment is kept with the validation, the file then « Commenté » (never lost, as a kept one)
- Pending edits on a file changed since → never dropped nor applied alone: the page asks « Reprendre mes modifications » (put over the file as it is now) or « Les abandonner »
- « Terminer la relecture » → also waits for this browser's pending edits, which it would leave out
- « Retirer le retour » → added on a kept comment, the only way to drop one before it is sent
- Edits changed after their comment was kept → the comment kept again just before « Envoyer », at once on « Annuler mes modifications »
- Working on something else than the comments (a side question, the last checks) → the files stay readable, one line saying the buttons come back
- « Finir sans moi » or « Terminer la relecture » → this browser's pending edits forgotten
- The chip's detail → « reprend tes retours » only, the current file's name gone with the plan
- A comment written and not kept, the shown file's included → blocks « Terminer la relecture » with « Un retour écrit n’est pas gardé », and is said beside « Envoyer » (finishing would lose it)
- « Côte à côte » in a narrow editor → two columns down to 400 px of editor, one column at or under it, on a phone (Monaco's own limit, 900 px, ignored the choice at 1280 px)
- The list's « Relecture · {v}/{N} » → on a line of its own under the row, never cut with the title

## Stages
1. selo-flow — `feat(guided-final-review): selo-flow — --guided-review replaces --step-by-step: the code read file by file before the commit`
2. selo-feed — `feat(guided-final-review): selo-feed — the guided review in the export, step marks dropped`
3. api — `feat(guided-final-review): api — guided review state, files read, comments sent together, finish`
4. web — `feat(guided-final-review): web — Relecture guidée in Nouvelle session, the review view, the list chip`

## Tests
- selo-flow: pilot, fastlane and build take `--guided-review` before `--worktree` and read its rules, no other skill does; no `--step-by-step` left but its refusal; the review sits after the browser test and before the commit; the mark accepted silently.
- selo-feed: open and done set the run's review; a missing, malformed or oversized list keeps the last; an old `step` mark sets nothing.
- api: waiting only once the turn ended, « à traiter » and read; a list out of the folder, a deleted, binary or oversized file; validate with and without edits, refused on a changed hash; a file changed after its validation to read again, an unchanged one kept; comments sent together with pending edits; finish refused while files or comments are left, naming edited files and the format line; an export with `stepByStep` read as an ordinary session; the migration; launch options.
- web: the switch per choice, « Itérer » included, and its flag's place; rail states and progress; the foot's buttons; pending edits across a reload; the comments under way; the chip; an old session's detail.
- browser: at 1280 px, launch switch and recap, read, edit, validate, comment two files, send, a file back on « Depuis ta lecture », finish; the review at 360 px.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [x] Stage 4 — web
- [x] Review
- [x] Browser test — open: typing in the diff editor is sometimes refused (« Cannot edit in read-only editor ») though labelled « modifiable », mostly after « Garder le retour » (likely, unproven: the diff editor does not always get `readOnly` turned off); an uncaught Monaco « no diff result available », seen once, no visible effect
- [x] Spec merged
