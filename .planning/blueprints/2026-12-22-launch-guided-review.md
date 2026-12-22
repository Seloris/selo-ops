# Launch a guided review on a session that has finished its work

Pages: `sessions-live`, `workbench` · Domain: `session`, `project` · Components: `selo-flow` (the plugin, `plugins/`), `api`, `web`

Any session whose work is done, merged or not, can be read file by file afterwards: Selo Ops rebuilds the list with one LLM request, then the review works as the one before the commit (#298). Ticket #307.

## Spec delta
- session + BR-109 — « Lancer une relecture guidée » is offered on a session of the export, launched with `--guided-review` or not, whose work is finished: its turn ended (« Terminé », « Tour terminé », closed or archived included) or its work is merged (BR-91), with at least one commit and one code or test file to read (BR-82's, less the specs, instruction files, changelog, version, lock and generated contract files); never on one at work or starting, waiting on the person (a question, a permission, a commit, a plan, a guided review), « Arrêtée » before its work was finished, nor on a landing session, an agent, a research or a recette.
- session + BR-110 — Launching it sends one LLM request that only reads the work's diff and rebuilds the review's list: those files in the order of the project's components and layers, each component's tests after its code, each with one sentence on what changed; one at a time per session, a second click joining the first, an archived session leaving the archive until its review ends; a restart of Selo Ops starts a request under way again, and a failed one keeps its reason and can be tried again; once ready, nothing is sent to the session before the person's first « Envoyer les retours », « Terminer la relecture » or « Finir sans moi ».
- session + BR-111 — The corrections of a launched review (BR-110) go, on a work not merged, to the session itself, on its branch, its landing entry registered again at the end; on a merged one, committed on the base branch directly included, to a new session under the reviewed one (BR-38), in a new worktree started from the base branch, made only when there is a comment or an edit to send, the files validated staying validated; the review then goes on in the session that took them as BR-97 to BR-100 say.
- session + BR-112 — A launched review finished with no edit nor comment (« Finir sans moi » too, its unsent comments dropped) sends nothing and makes no commit nor worktree: the session is again as it was before, ready to merge when it was.
- session ~ BR-10 — « … nor the one asking it for its handover (BR-80): … » → « … nor the one asking it for its handover (BR-80), nor the person's word on its guided review (BR-97, BR-111): … »
- session ~ BR-24 — « … or its update (`project` BR-44), or a worktree's landing (BR-47) … » → « … or its update (`project` BR-44), or the corrections of a merged work's guided review (BR-111), or a worktree's landing (BR-47) … »
- session ~ BR-38 — « … shown as a mention alone (`question-sheet` BR-13), or because it recreates … » → « … shown as a mention alone (`question-sheet` BR-13), or because it carries on that session's guided review (BR-111), or because it recreates … »
- session ~ BR-97 — « A session whose turn ended on its guided review (BR-96) is « Code à relire », … » → « A session whose turn ended on its guided review (BR-96), or whose launched one (BR-110) is ready, is « Code à relire », … »
- project + BR-55 — A worktree whose session has a launched guided review (`session` BR-110), from the click until the review ends with nothing sent, else until the session is « Terminé » again, is held as BR-20 holds one: its entry is landed by nobody, « Valider et merger » included, and « Nettoyer » and BR-18 leave it; the review is refused while a landing of that worktree starts or runs, and archiving the session lifts the hold, refused while the person's edits are in the work's files, not yet sent, or while the corrections are on their way.
- sessions-live + FR-245 — « Lancer une relecture guidée » (`session` BR-109) stands in the « Fichiers » tab beside « Explorer » (FR-54), in the head of the « Fichiers modifiés » window (FR-55), which it closes, in « Plus d'actions » (FR-88) after « Revue de code » and in the context menu (FR-165) before « Archiver », never in the detail's head; it launches at once and opens the session on « Relecture » (FR-224); it is not shown where it is not offered, nor in « Fichiers » and its window over a failed preparation (« Réessayer », FR-246), and disabled with its reason when the corrections could not be sent (FR-127's reasons, a worktree gone before its merge, a merge under way, a selo-flow too old).
- sessions-live + FR-246 — While the list is rebuilt, « Relecture » shows « Préparation de la relecture… » with the count of files and « Annuler », and the row and card « Relecture en préparation »; a failure shows « La relecture n'a pas pu être préparée », its reason, « Réessayer » and « Fermer ».
- sessions-live + FR-247 — A launched review of a merged work says « Travail déjà mergé : tes corrections iront dans un nouveau worktree »; sent, it reads « Relecture poursuivie dans {session} », a link; ended with nothing to send, it gives the thread back with the toast « Relecture terminée, rien à corriger ».
- sessions-live ~ FR-224 — « … with « Construction · relecture » as its step (FR-215), … » → « … with « Construction · relecture » as its step (FR-215), a launched one (`session` BR-110) keeping its work's own step until its corrections are sent, … »
- workbench ~ FR-75 — « … with no « Relire » until its next footer. » → « … with no « Relire » until its next footer; one held by a launched guided review (`project` BR-55) reads « Retenu : relecture guidée en cours », its « Relire » opening that review. »
- workbench ~ FR-59 — « … « dans la File de merge », « app lancée », … » → « … « dans la File de merge », « relecture guidée en cours », « app lancée », … »

## Business decisions
- Content of a merged work → the files as they are today on the base branch against what they were before the work, later changes by others included; a file removed since is left out (the corrections start from today's code).
- Who corrects a merged work → a new session, started at the first send; until then edits stay in Selo Ops (the old session's folder is gone and cannot be resumed; decision 8 wants no worktree for nothing).
- « Review attendue » on the same work → the guided review does not validate it; « Valider et merger » comes back once the review ends (two different approvals).
- A way out → « Finir sans moi » or « Annuler » at any time before the first send, so that a merge is never held by a forgotten review.
- A correction stopped midway → the merge stays held until the session finishes or is archived (else the version before the corrections would land).

## Technical defaults
- LLM request → the headless run of the to-do estimates and the tickets' entry (no tool, no hook, no transcript, a JSON schema), Sonnet, 3 minutes, the diff on its input, capped per file and in all, with the commit subjects and the recap; not held by the quota, as any reply of the person.
- What the model decides → each file's sentence, its layer and whether a tool generated it (then left out); the files, their component, code or test, and the order come from git and the manifest; an unknown path is ignored, a file with no sentence listed without one; nothing left to read is a failure that says so.
- « Code file » → decided by path alone, so the offer costs no request nor git run on the refresh (a contract file, known from the manifest, is left out at the rebuild); Markdown counts only inside a plugin (`.claude-plugin`); a detached project's selo files never do.
- Before and after → not merged: merge base with the base branch, against the worktree as it is on disk; merged: parent of the work's first commit on the base branch, against that branch's commit read at the launch, from which the new worktree starts.
- Paths → from the checkout's root in a launched list, whatever subfolder the session was opened in.
- Storage → one row per session (state, reason, list, base, commit read, worktree, was archived), its key refusing a second launch; what the person read stays in the readings' table, which a former review's `done` mark no longer clears while a launched one is open; an `open` mark made after the send takes over from the row.
- Edits of a merged work → kept as content with the reading; at the first send the worktree is made at the commit read (`{worktree or session}-review`, numbered when taken), the edits written, their hashes taken again on disk (line endings), the readings copied to the new session; a failed launch keeps the review open, that worktree reused, or made again when it is gone.
- New session → started in the base checkout with `--worktree {name}`, which selo enters; it adds a detached project's companion worktree itself.
- Hand-off to selo → `/selo-flow:fastlane guided {list file}: {the review's message} [--worktree {name}] --questions none`, the list file written by Selo Ops in its usual place at the send; later rounds keep today's `Guided review:` replies; both count as the person's word (20 000 characters).
- selo-flow's `guided` → reads the rules' new section « After the work »: no approach nor reviewer; the replies as today; at the end the corrections committed, then squashed into the work's commit and registered again (not merged, when it was registered), or landed as a work of its own from the new worktree; nothing changed, no commit.
- Plugin too old → the action asks for the selo-flow version that brings `guided` (an older one would read it as a request).
- Merge hold → its own reason beside the review's, the hold recorded before the landing check and read again once a landing is marked starting, so a click and the automatic landing never both pass; `409` with its own code for « Merger », a train and the dev agent's tool; a landing typed by hand is not covered, as today.
- Merged by hand while under review → the review fails with that reason, « Réessayer » rebuilds it as merged.

### Decided during build
- `guided` against a request starting with that word → it needs a path ending in `.json` and a colon after it (a free request may start with « guided »).
- A correction that asks for a new page or entity → answered with the lane to use, no change (a review corrects, it never switches lane).
- Landing entry already `landing` when the review ends → the session stops before any commit and says so (a moved branch would fail that landing).
- Nothing changed after a message was sent → the done footer with its recap line alone, so that the session is « Terminé » again and the merge hold lifts.
- Oldest selo-flow accepted → 3.27.0, the version Stage 1's changelog fragment (minor) gives over 3.26.0; to check again at the landing (`GUIDED_PLUGIN_MIN`). An unknown version is too old.
- A project whose manifest cannot be read → its files listed by path, without a component, rather than a failure (the order is a comfort).
- « Arrêtée » is offered only when Selo Ops stopped a run whose turn had ended, or when the work is merged.
- Merged with its worktree gone and no landing by Selo Ops → told by its last commit's subject on the base branch since the run (a landing by hand squashes, the sha is lost).
- Untracked files of a worktree → listed only when the session wrote them (a stray file is nobody's work).
- Moved files → listed as one deleted and one new, git's renames being off everywhere else in Selo Ops.
- « Tout archiver » of a parent's finished children leaves out one with a launched review; archiving that one session drops the review.
- The hold → any launched review still there, a failed one included, until « Fermer » (the review has not ended).
- « Annuler » over edits already written in an unmerged work's files → refused, « Finir sans moi » sends them (else they would stay uncommitted, seen by nobody).
- A run started by the person during the review → the review goes on over it: nothing taken while the session works, the files changed since to read again; a guided review the session itself comes to after the launch shows in its place.
- Merged by hand while under review → seen by the watch once the worktree is gone; « Réessayer » keeps the comments not sent, without their pending edits, and every file is to read again.
- « Demander des corrections » stays possible during a launched review; only « Valider et merger » is refused.
- A launched review on a closed session → « Code à relire », but not « à traiter » (BR-04 keeps to open sessions).
- The new session of a merged work's corrections, and the quota → not held by it, as any reply of the person (`session` BR-68); its mode, model and effort are the reviewed session's.
- Its name → « Relecture : {title of the reviewed session} », its first prompt being no request (BR-10); as any development launched, it goes on the reviewed session's ticket, else gets its own (`ticket` BR-28).
- An edit « really changes » a file → against the commit read once merged, else against the work's last commit (`git diff HEAD`); one put back neither sends nor blocks « Annuler ».
- The session comes back from the corrections without its list (a failure, a stop) → the review waits on the person again, their next word sent in the first one's shape; no « Annuler » any more (`guided_sent`).
- An archived session once its corrections are done → back in the archive, as BR-110 says, unless its new commit waits on « Review attendue »; a merged one at the send, since the review goes on elsewhere.
- A merged work's hold → ends at the send (its session has nothing left to do); the new worktree is held from « Nettoyer » until the new session is in it.
- A merged work's review once sent → its row stays for the link to the new session; the action is offered again once that session no longer works, a new launch replacing the row.
- A review dropped after a failed launch → its worktree is left clean, its edits taken back, for « Nettoyer » to remove (never forced away).
- « Réessayer » → also disabled with its reason while the launch would be refused (FR-245's reasons, the session at work or waiting); « Fermer » stays.
- A failed preparation → nothing on the row nor the card (FR-246 names none); it shows on opening the session.
- What the session tested (FR-224) → not shown on a launched review, which tested nothing: « non lancé » would read as the work's own.
- « Archiver le merge » → leaves out a work whose launched review is prepared, ready or failed (its archive would drop the review).
- The version asked for a selo-flow too old → written in the web too (`guidedView.ts`), beside the API's `GUIDED_PLUGIN_MIN`: both change together.
- Demo → on atelier-web, selo-flow 3.27.0: « Étiquette de retour » (worktree, not merged), « Trier les produits par nouveauté » (on `main`), « Le filtre par taille… » (failed, « Réessayer » works); its fake run answers in 2 s; « Lancer les sessions en CLI » is off there, to turn on in « Réglages » first.
- « Annuler » once the list is ready → « Annuler la relecture » at the review's foot, asked first since what was read is lost; gone once `sent`.
- A merged work's review → its « Envoyer » and « Terminer » held by the CLI mode off alone, whatever holds the reviewed session; an end with no edit, merged or not, held by nothing (it sends nothing).
- The end's toast → told from the session read again after it: nothing sent, sent to the session, or to a new one; not read, « Relecture terminée » alone.
- « Relecture poursuivie dans {session} » → a line over the reviewed session's thread, « une nouvelle session » until the new one is listed.
- What this browser holds unsent (pending edits, comments written) at a merged work's send → goes on in the new session; edits on a file whose line endings differ there ask « Reprendre mes modifications ».
- A launch, « Réessayer » included → drops this browser's pending edits of that session (they reappeared on the rebuilt list, while the `merged` failure says them lost).
- An entry held by both its review and a launched one → « relecture guidée en cours » shown, « Relire » opening the session it was launched on, even at work.
- Archiving an unmerged work with the person's edits on disk, not sent → refused with its reason, as « Annuler » (`project` BR-55): lifting the hold would let the entry land without them. A merged work's edits, kept in Selo Ops alone, still go with the archive.
- A send with no answer in time, or cut by a restart → its outcome is recorded as unknown before it goes: the review waits on nobody, nothing is sent, dropped nor archived, until a session shows the corrections (then sent, that session adopted) or 3 minutes pass (then to send again). A session adopted so is not put on the reviewed one's ticket.
- The worktree of a failed send → taken again or cleaned only while it holds exactly what Selo Ops wrote, no session in it; else another one is made and it is left as it is.
- The ticket a merged work's corrections get → « Corrections de la relecture guidée de « {title} ». » as its request, never the prompt.
- « Archiver les sessions mergées » of the dev agent's tools → leaves out the same works as the web's.

## Stages
1. selo-flow — `feat(launch-guided-review): selo-flow — fastlane guided: a guided review taken up after the work`
2. api — `feat(launch-guided-review): api — the finished sessions that offer it, the list rebuilt by one headless run`
3. api — `feat(launch-guided-review): api — a launched review read, edited and ended, its merge held`
4. api — `feat(launch-guided-review): api — the corrections sent to the session, or to a new worktree and session once merged`
5. web — `feat(launch-guided-review): web — Lancer une relecture guidée in Fichiers and the menus, its preparation and failure`
6. web — `feat(launch-guided-review): web — the launched review's end and follow-up session, the merge held in File de merge`

## Tests
- selo-flow: `guided` in the fastlane's hint and rules; no reviewer after it; the three ends (squashed and registered again, new worktree, nothing changed).
- api (2): offered or not per state and kind, merged by landing, by a train and directly on the base branch, archived, docs only; order, generated file, missing sentence; two clicks, cancel, timeout, retry, restart; real repositories, a fake runner.
- api (3): content on disk and at a commit; edits kept unwritten once merged; ended with nothing sent, archive restored; the hold against « Merger », a train, the automatic landing, « Nettoyer », a click during a landing, its release; an old `done` mark.
- api (4): reply on the branch; worktree, edits, readings and parent of the new session, none without a change; a failed launch tried again; the takeover by the `open` mark; the request and title unchanged; a detached project.
- web: where the action shows and its reasons; the shown state of a launched review; the hold's tag; the demo holds one session not merged, one merged, one failure.
- browser: at 1280 px, launch from the tab, the window and both menus, preparation, failure then « Réessayer », validate all and end with nothing, comment on a merged one and follow its link, the held entry in « File de merge »; the tab, the preparation and the review at 360 px.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — api
- [x] Stage 3 — api
- [x] Stage 4 — api
- [x] Stage 5 — web
- [x] Stage 6 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
