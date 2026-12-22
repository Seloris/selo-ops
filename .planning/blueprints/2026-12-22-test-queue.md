# Test queue: one branch at a time tested in the main checkout, before the merge queue

Pages: `workbench`, `sessions-live`, `projects` · Domain: `project`, `ticket`, `session`, `settings` · Components: `selo-flow` (the plugin, `plugins/`), `api`, `web`

On a project whose app runs only in its main checkout (Kookiz: fixed ports, URLs, one database), agents develop in parallel but the person tests one branch at a time, there, before it is merged. Ticket #306.

The delta is written against `main` at 0.178, 17 releases ahead of this branch: stage 1 starts by merging `refs/heads/main` into it.

## Spec delta
- settings + BR-41 — « File de test » is a project's own setting, « Non » (the default) or « Oui », kept in the project's file of BR-08 alone, never in the user file, so never « Hérité »: « Oui » sends the project's finished branches through its « File de test » (`project` BR-56) unless their work says otherwise (`ticket` BR-31), and is refused with its reason while the installed selo-flow is too old for it; « Non », refused while a branch is under test, its merge included, sends the branches waiting to « File de merge », and nothing of the queue shows on the project.
- settings ~ BR-08 — « … and « Verbosité des agents » in that file (BR-38), which Claude Code lays … » → « … , « Verbosité des agents » (BR-38) and « File de test » (BR-41) in that file, which Claude Code lays … »
- settings ~ BR-35 — « … each « Prêt » entry of the project not held (`project` BR-07, BR-20), oldest first, … » → « … each « Prêt » entry of the project neither held nor waiting for its test (`project` BR-07, BR-20, BR-56), one that skips its test with a migration aside, which waits for the person's click (`project` BR-63), oldest first, … »
- settings - Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but the flow settings of BR-32 (BR-08), the `SELO_MODE` they replace (BR-33) and `outputStyle` (BR-38): never shown nor written. »
- settings + Non-goal: « Claude Code's versioned project settings file, and every key of a project's local file but the flow settings of BR-32 (BR-08), « File de test » (BR-41), the `SELO_MODE` they replace (BR-33) and `outputStyle` (BR-38): never shown nor written. »
- project + BR-56 — While a project's « File de test » is on (`settings` BR-41), each finished branch (a landing entry, BR-07) whose work goes through it (`ticket` BR-31) waits there, oldest first, until it is validated, abandoned or moved to « File de merge »: until then nobody lands it (« Lancer le merge », « Tout merger », the dev agent, « Valider et merger », Selo Ops itself); what another rule says of an entry waiting in « File de merge » holds for it otherwise, and a « Retenu » one (BR-20) is neither tested nor sent to the merge before its review is validated.
- project + BR-57 — A branch of a project whose « File de test » is on frees its worktree once its work is registered, its session's turn over and its review not holding it: the worktree and, detached, its companion's are removed, their branches kept, so that the main checkout can take the branch; never forced, and never while either holds a change not committed, a session works there, its app runs or it holds a lock that is not a Claude Code lock whose process ended, the reason shown and the worktree freed once that ends; the branch is then no « Orphelin » (BR-07), and Selo Ops makes its worktree again, at the same place on the same branch, whenever its session has to work on it outside a test (corrections, a merge's conflict, a relaunch).
- project + BR-58 — « Tester » puts the project's main checkout, and a detached project's companion with it, on the branch itself, never a copy, on the person's click alone and one branch at a time per project; it is refused, nothing changed, while the checkout holds changes not committed, new files included (each named; the files Selo Ops itself writes there, BR-08, `ticket` BR-01, `todo` BR-01, are carried along and never count unless git cannot carry them), is on another branch than the base one, a landing or a session without worktree works there (`session` BR-113), the last tested branch is not merged, or the branch's worktree cannot be freed (BR-57); Selo Ops starts and restarts no server for it.
- project + BR-59 — A branch taken for its test first receives the base branch's commits it lacks, its own work staying one commit; a conflict is settled by a session Selo Ops starts in the checkout, a business choice asked of the person there, and the test starts only once the update is done.
- project + BR-60 — « Validé » is the person's yes to the merge, whatever « Merge » says (`settings` BR-32): refused, nothing changed, while the checkout holds changes not committed, each named as BR-58 names them, an agent still works on the branch or its review holds it (BR-20), it puts the checkout back on the base branch and starts the branch's landing (`session` BR-47); the branches that skip their test and are to be merged go next, then only the following test is offered; a merge that ends without landing keeps the branch as « Merge échoué » with its reason, no other test starting until it is merged, tested again or abandoned.
- project + BR-61 — A problem found during a test is fixed by a new session Selo Ops starts in the main checkout on the branch in place, with the person's text (2000 characters at most), listed on the branch's ticket; it commits on that branch, registers it again as one commit with the work's own message, and merges nothing; the queue waits, and the branch is then « À retester », its passes counted.
- project + BR-62 — « Abandonner » takes the branch under test out of the queue, neither merged nor deleted, and puts the checkout back on the base branch, an update of BR-59 not finished being undone; refused while an agent works on it or the checkout holds changes not committed, each named.
- project + BR-63 — A branch has a migration when its work adds a file to a migrations folder of the project, named in every warning; Selo Ops only warns, before the branch is tested, before it is merged without a test, and, once it is abandoned after its test, by a reminder kept until « C'est fait »; it never runs, saves, restores nor reverts anything in the database.
- project + BR-64 — While the main checkout is on a branch under test, what landed is read from the base branch, never from the checkout: the changelog, the version, « Mergé », the Journal, the « Récap » cards and the commits a session made there, so that a branch under test never reads as merged; the specs, the ideas and the technical debt stay read from the checkout (BR-01), so they are the tested branch's, except those of a detached project's home in the vault, which stay the vault's.
- project ~ BR-01 — « … (the folder whose repository is its own), … » → « … (the folder whose repository is its own; what landed from the base branch while that checkout is on a branch under test, BR-64), … »
- project ~ BR-07 — « … is « Orphelin », shown and removable, never landed. » → « … is « Orphelin », shown and removable, never landed, unless Selo Ops freed that worktree for a test (BR-57). »
- project ~ BR-15 — « … it is refused while a landing session of the project runs or starts (`session` BR-49), and when … » → « … it is refused while a landing session of the project runs or starts (`session` BR-49), while a branch is under test (BR-58), and when … »
- project ~ BR-55 — « … its entry is landed by nobody, « Valider et merger » included, and … the review is refused while a landing of that worktree starts or runs, and … » → « … its entry is landed by nobody, « Valider et merger » included, nor tested (BR-58), its worktree, made again when it was freed for a test (BR-57), staying there meanwhile, and … the review is refused while a landing of that worktree starts or runs or its branch is under test (BR-58), and … »
- ticket + BR-31 — In a project whose « File de test » is on, each work goes through it or not: its ticket and its session share one choice, the project's setting until the person changes it, from the launch until the branch's merge starts, changing it on one changing it on the other; an orchestrator's child starts with its ticket's choice, then has its own (BR-24); it is fixed while the branch is under test, and a finished branch whose choice changes moves at once from one queue to the other; a work with no new worktree has no choice, having no branch to test.
- ticket + BR-32 — A ticket stays in « Review » while its branch waits for its test, is under test or is corrected there (`project` BR-61), the text of a correction sent from its card (BR-29) then going to the branch under test as a problem found; abandoned (`project` BR-62), it is back in « Construction », « Bloqué » with « Test abandonné », and « Relancer un dev » goes on in that same branch, its worktree made again (`project` BR-57).
- ticket ~ BR-28 — « … a landing (`session` BR-47), a research nor a recette, is recorded, … » → « … a landing (`session` BR-47), a session Selo Ops starts on a branch under test (`project` BR-59, BR-61), a research nor a recette, is recorded, … »
- session + BR-113 — While a branch is under test in a project's main checkout (`project` BR-58), its update and correction included, Selo Ops starts no session that would work in that checkout without a worktree of its own, a ticket's « Sur le checkout » and an « Action suivante » included, nor sends one there a reply, said « Le checkout teste {branche} : lance dans un nouveau worktree, ou attends la fin du test. »; the agents that edit no code (the dev agent, an orchestrator, a research, a recette, a question sheet's discussion) go on, and so do the test's own sessions (`project` BR-59, BR-61).
- session ~ BR-24 — « … a recette (`qa` BR-01) or a question sheet's discussion (`question-sheet` BR-10), … from the Dashboard Projet's « Lancer le merge » or « Tout merger » (`workbench` FR-11, FR-35) or … » → « … a recette (`qa` BR-01), a question sheet's discussion (`question-sheet` BR-10) or the update or correction of a branch under test (`project` BR-59, BR-61), … from the Dashboard Projet's « Lancer le merge », « Tout merger » or « Validé » (`workbench` FR-11, FR-35, FR-78) or … »
- session ~ BR-49 — « … from the Dashboard Projet's « Lancer le merge » or « Tout merger » (`workbench` FR-11, FR-35) or … » → « … from the Dashboard Projet's « Lancer le merge », « Tout merger » or « Validé » (`workbench` FR-11, FR-35, FR-78) or … »
- session ~ BR-94 — « … « Valider » alone for a work with no entry; … » → « … « Valider » alone for a work with no entry, or whose entry waits for its test or is under test (`project` BR-56); … »
- workbench + FR-77 — In a project whose « File de test » is on, « File de test · {n} » stands at the left of « File de merge », shown even at 0, {n} the branch under test and those waiting, and opens a pop-up as FR-25's does, whose head gives « Checkout : {branche} », the main checkout's branch; with nothing waiting nor under test it says « Aucune branche à tester. Une branche finie par un agent arrive ici, avant la file de merge. »; below 640 px it takes the screen's width.
- workbench + FR-78 — The branch taken shows first, with its state (« Mise à jour avec {base} », « En test », « Correction en cours », « À retester », « Merging… », « Merge échoué »), « {n}e passage » from the second test on, « Migration », « #{n} », since when, its subject and its recap, then « Validé », « Signaler un problème » and « Abandonner », each disabled with its reason on hover while an agent works; an update shows the files in conflict; an agent at work, waiting on the person or stopped is said with « Voir la session »; a merge shows « Validé », « Checkout remis sur {base} », « Merge dans {base} », and a failed one « Relancer le merge », « Remettre en test » and « Abandonner »; a held one (`project` BR-20) shows its reason and « Relire » before « Validé ».
- workbench + FR-79 — Under it, the branches waiting show with their rank, « Migration », « #{n} » and subject; with nothing under test the oldest is « Prochaine », never taken alone, and each has « Tester », absent during a test (« La branche suivante se prend une fois ce test terminé. ») and disabled during a merge with « Après le merge de {branche} »; each has « Merger sans test », the person's yes to its merge, a « Retenu » one « Retenu : {raison} » and « Relire » alone, one whose worktree is not freed its reason in « Tester »'s place.
- workbench + FR-80 — « Tester » takes the branch at once, asking first only for one with a migration: « Tester {branche} ? », its migrations named, the advice to save the database first and that Selo Ops saves, restores and reverts nothing there, « Annuler », « Tester quand même »; a checkout with changes not committed opens « Le checkout a des changements non commités », each file with « modifié », « nouveau » or « supprimé », « Fermer » and « Réessayer », as « Validé » and « Abandonner » do.
- workbench + FR-81 — « Signaler un problème » opens « Ce qui ne va pas » in the block, with « L'agent corrige dans le checkout, sur {branche}. La file attend. », « Annuler » and « Envoyer à l'agent »; sent, the text stays shown until the fix, whose recap takes its place; a refused or failed start keeps the text with its reason.
- workbench + FR-82 — « Abandonner » asks « Abandonner {branche} ? », saying that it leaves the queue neither merged nor deleted and that the checkout goes back to {base}, and, with a migration, that the database may hold it; then « Base à remettre en ordre » names the branch and its migrations in the pop-up until « C'est fait », blocking no test.
- workbench + FR-83 — In « File de merge » of a project whose « File de test » is on, an entry that skips its test shows « Sans test », « Migration » with « Migration jamais essayée : le merge attend ton clic, même en merge automatique. », and « Mettre en file de test » until its merge starts; during a test it says « Attend la fin du test de {branche}. », adding « puis part au merge » when it will go alone, « Lancer le merge » and « Tout merger » disabled with « Le checkout est sur {branche} »; merging one with a migration asks « Merger {branche} sans test ? » first, its migrations named.
- workbench + FR-84 — « Passer par la file de test », a switch set as `ticket` BR-31 says, with « Dans les réglages du projet : oui. » and where the finished branch goes, shows in a ticket's « Réglages du lancement » after « Lane » (FR-53), for « Orchestrateur » too, hidden with « Sur le checkout », and in a ticket's detail under its steps (FR-48) from its launch on, disabled under test (« « Validé » l'envoie au merge. ») and from its merge on (« La branche part dans {base} : trop tard pour la tester ici. »); a changed switch saves at once, a failed save putting it back with its reason.
- workbench ~ FR-25 — « … then the « Prêt » entries not orphan whose landing session was not launched … » → « … then the « Prêt » entries neither orphan nor waiting for their test (`project` BR-56) whose landing session was not launched … »
- workbench ~ FR-42 — « … « Orphelin », `project` BR-07, BR-17) and worktree while in « Review », … » → « … « Orphelin », `project` BR-07, BR-17), or « En test », « À tester · {n}e » or « Sans test » in a project whose « File de test » is on (`project` BR-56), and worktree while in « Review », … »
- workbench ~ FR-67 — « … « Orchestrateur » chosen keeps « Modèle » and « Effort » alone, the orchestrator's, … » → « … « Orchestrateur » chosen keeps « Modèle » and « Effort », the orchestrator's, and « Passer par la file de test » (FR-84) alone, … »
- sessions-live + FR-248 — In a project whose « File de test » is on, « Nouvelle session » shows « Passer par la file de test » under « Nouveau worktree » (FR-95) while that switch is on, set as the project's setting at each window and never remembered, for this session alone (`ticket` BR-31).
- sessions-live + FR-249 — In such a project, a session working in a worktree, or whose finished branch is not merged, shows « File de test » as a switch at the end of its head's third line (FR-19), with a ticket or not, the same choice as its ticket's (`ticket` BR-31), where it goes on hover, disabled as `workbench` FR-84 says; when the line lacks room it stands among « Plus d'infos » (FR-235).
- sessions-live ~ FR-245 — « … a merge under way, a selo-flow too old … » → « … a merge under way, its branch under test, a selo-flow too old … »
- projects ~ FR-26 — « … its head counting its eleven settings and those this project sets (« {n} changés »), the ten flow settings (`settings` BR-32) in three themes, … « Relectures et merge », each « Hérité » or one of its values, … » → « … its head counting its twelve settings and those this project sets (« {n} changés »), the ten flow settings (`settings` BR-32) in three themes, … « Relectures et merge », where « File de test » (`settings` BR-41), « Non » or « Oui » alone, stands before « Merge », each other « Hérité » or one of its values, … »

## Mockup
[« File de test », its choices and its dialogs](../mockups/2026-12-22-test-queue.html)

## Business decisions
- A merge that fails after « Validé » → the branch stays first as « Merge échoué », with « Relancer le merge », « Remettre en test » and « Abandonner », and no other test starts (rule 7: the next one starts from a base that holds it).
- Files Selo Ops writes itself in the checkout (tickets, to-do, ideas) → never block « Tester », « Validé » nor « Abandonner » (Kookiz keeps its `.planning/` in its repository: every click would be refused).
- A « Retenu » branch → keeps its worktree until its review is validated (its corrections go to its session, there); a correction that asks a review again is read before « Validé ».
- « Merger sans test » → is the yes to that merge, « Merge : Je le lance » included; unticking the switch only moves the branch, « Merge » then deciding.
- What a session « Sans worktree » is → any session in the main checkout that could edit it, a bare question included; the agents that edit no code are not concerned.

## Technical defaults
- Who runs git → selo-flow's `landing.mjs`, through the installed plugin as the servers are run: the entries have one writer, one lock, one companion logic. New: `free`, `restore` (the worktree removed, made again on its branch), `test`, `untest` (the checkout put on the branch and updated, put back on the base), exit codes as `land`'s, dirty files listed as JSON.
- `add` and `resync` from the main checkout on a registered branch → keep the entry's worktree name, folder and fragment (today the entry would take the repository's folder name); commits made on top of the entry's, an agent's or the person's, are squashed under its message, their `Spec:` ids joined.
- `resync` with its worktree gone → in the main checkout when it is on that branch, else in a worktree made again (today: « worktree is gone »); `land` already works from the branch.
- « Validé » on a branch that moved since its entry → registered again first, so nothing is merged as it was before a fix.
- Companion → a `.selo/` clone switches branch with the project; the vault, the person's live folder, never does: when the branch holds selo work or `.planning/` lies in the home, the checkout gets the companion's worktree at `.selo/`, which `manifest.mjs` (and selo-feed's copy) then prefers, removed with the test; Selo Ops keeps reading the vault.
- A worktree made during a test → always from `refs/heads/{baseBranch}`, never by the session's worktree tool, which may start from the checkout's branch (the untested work would slip into another branch): a rule of `rules-worktree.md`.
- Correction → `/selo-flow:pilot {text} --fastlane --questions unforeseen` in the checkout, auto mode, no worktree option, « Modèle des sessions »; its own rules in `rules-landing.md`, **A branch under test**: no sync, no landing, no changelog entry of its own.
- State → Selo Ops' database, one row per branch (state, since, passes, problem, session, merge asked) and one per abandoned migration; the checkout's `HEAD`, read from its file, decides: a branch switched by hand leaves « En test » for the waiting list. The entry alone says a worktree was freed.
- Choice → on the ticket in its file, on the session in the database when it has none or is an orchestrator's child; unset follows the project's setting; never sent to the dev agent.
- Setting → `SELO_TEST_QUEUE` (`on`), read by Selo Ops alone; a landing typed by hand in a terminal is not held, as for « Retenu » today.
- Migration → an added file under a folder named `migrations` or `drizzle` (any case), less `*.Designer.cs`, `*ModelSnapshot.cs`, `meta/`, shown without its extension.
- Freeing → on the server's timer beside the automatic landing, the finished session stopped first (it holds the folder on Windows), and again at « Tester »; Selo Ops' base checkout's API alone, as the automatic cleanup.
- « Validé » → what would refuse the launch (CLI off, quota, a landing running) is checked before the checkout moves; a launch failing after reads « Merge échoué ».
- Loading, errors, light theme → the pop-up opens on the last read, then every 5 s with the queue; a click shows its button busy, the others disabled; a refusal worded from its code (FR-10); the mockup's colours through the skin's tokens, checked in both themes.
- Two clicks, two windows → one action per project at a time, the second refused as under way.
- Versions → the plugins' fragments in `plugins/{plugin}/changelog.d/test-queue.md` (`minor` for selo-flow, `patch` for selo-feed), the landing moving them; Selo Ops asks for the selo-flow version they give.

### Decided during build
- An update not finished, at « Abandonner » → `untest --abort` undoes it; plain `untest` refuses it (exit 3), so « Validé » never loses a merge under way; a file edited outside the merge blocks, named.
- Selo Ops' own files → `.planning/tickets.json`, `todo.md` and `ideas.md`, carried unless the branch holds another version of the one changed (then named, exit 5), and never taken into the work's commit.
- A re-registration from the checkout → keeps the entry's `readyAt`, so its rank; `freedAt` on the entry says the worktree was freed.
- `Spec:` ids joined → an id the work added stays `+` when a fix edits it, and goes when a fix removes it; a side the entry had no work on takes the fix's own message.
- `free` → also refuses a branch moved since its entry (exit 4), whose worktree holds work not registered; ignored files go with the worktree, as at a landing.
- `land` → checks again under its lock that the checkout is on the base branch, a test being able to take it in between.
- « Non » after a failed merge → refused too: the branch is still first in the queue (merged, tested again or abandoned first).
- No selo-flow installed, or one before 3.28.0 → « Oui » refused (`plugin_missing`, `plugin_too_old`); a value already held is never refused.
- A choice made on a session before a ticket records it → holds for that ticket until one is made there; a child's next step starts with that child's choice.
- An orchestrator's ticket → its choice is for the children to come, never fixed by one child's test, only once its work landed.
- A project's settings file that cannot be read → reads « Non » here; the automatic landing already stops on it.
- (Business) That same file unreadable → on a project whose queue was on at its last readable read (kept in Selo Ops' settings, `testQueueProjects`), no merge starts at all, clicks included, refused `test_queue_unreadable` until it is repaired; any other project lands as before.
- (Business) Only the branches waiting for their test have their worktree freed; one that skips it keeps its own until its merge, as today.
- (Business) Removing an entry whose worktree was freed → makes that worktree again first (its branch gone: the entry removed all the same); refused while its branch is under test, its merge included.
- A finished branch's choice → its committing session's when a ticket holds it, else that of the ticket's session in the same worktree; a branch no known session made is tested.
- « Merge échoué » → the checkout being back on the base branch, the branches that skip their test may land; while a validated one merges, it alone may.
- An interrupted landing's entry → waits for its test again unless it was validated; a « Échec » one stays in « File de merge ».
- A freed worktree refused by the plugin → its reason kept in memory, tried again after 30 s; a session at work or a landing running: not tried.
- Migrations → git asked once per commit; while it cannot say what was added, every migration file changed counts.
- The dev agent's « land » of an untested branch with a migration → allowed, made only on the person's explicit request.
- (Business) « Valider et merger » a branch that skips its test while another is under test → its merge is kept as asked (`landing: queued`) and goes after the test, no refusal.
- (Business) A branch that skips its test and is about to merge → « Tester » refused (`merge_pending`) until it merged; never while no session can start (quota, CLI mode off), nor for a merge whose launch failed.
- (Business) A session at work in the main checkout, one waiting on the person included, refuses « Tester » and « Validé » (`checkout_session_working`, its title given); the agents that edit no code aside.
- (Business) « Merge échoué » whose launch failed → never started again by itself, even under « Seul quand rien n'attend »: the person's « Relancer le merge ».
- « Relancer le merge » → « Validé » again, « Remettre en test » → « Tester » again: no route of their own; a landing may then start again for a commit whose first one ended.
- « Tester » and « Validé » → answer once git is done (a worktree's removal may take minutes), the state read meanwhile as « Mise à jour »; one action per project at a time (`test_action_running`).
- An update's conflict → its session started without skill nor ticket, the plugin's rules named by their path; Selo Ops runs `test` again 30 s apart once no session works there, which ends the update; no session could start: « Tester » again starts it.
- The passes → counted when a test starts (an update done).
- A branch no known session made → its choice kept on its own row (`PUT …/landings/{worktree}/test-choice`); a yes to its merge forgotten once it is to be tested.
- A landing launched with no session id known → reads « Merge échoué » (`landing_ended`) until its entry goes: the limit `session` BR-49 already has.
- `testChoice` of a ticket → an inline nullable object in the contract, not a reference: the generated front types lose a nullable reference's null.
- The switch at a ticket's launch → sent only once changed (the api keeps the ticket's choice otherwise), always sent by « Nouvelle session » while it shows; it starts from the ticket's own choice, « Oui » for a new ticket.
- (Business) The switch shows on a ticket's launch menus and « Nouvelle session » only → not on a proposal's « Oui », an « Action suivante » nor a recette, whose works are tested by default and changed from the session's head.
- (Business) An orchestrator's ticket → its hint speaks of « ses prochaines sous-sessions ».
- « File de test » → counted among the settings the project sets only at « Oui »; « Merge »'s help names « Validé » only while it is on.
- The session head's switch → among « Plus d'infos » below 620 px of the centre's width, a line « Test ».
- A session's end text → « en file de test » while its work waits for its test, as the push already says.
- `checkout_under_test` → worded with its branch in « Nouvelle session », a reply and a ticket's launch; the base branch's change refused under test is worded too.
- The ticket's `test_abandoned` stall and its history's « test » and « abandonné » → worded here, the front not compiling without them; stage 7 keeps or changes the words.
- (Business) A correction that stopped before its end → stays « En correction », the person choosing: « Validé » as it is, « Signaler un problème » again, or « Abandonner ».
- (Business) « Abandonner » → also possible on an update not finished and on a « Merge échoué », never during a merge; the migration reminder only for a branch that was tested at least once.
- (Business) « Demander une correction » on the card of a ticket whose branch is under test → does the same as « Signaler un problème », an orchestrator's ticket included; the ticket stays in « Review ».
- (Business) A ticket whose test was abandoned → back in « Construction », « Bloqué » at once (`test_abandoned`), with « Relancer un dev » and « Déjà livré »; relaunched, its session is told to go on in the same worktree and branch.
- (Business) « Sur le checkout » chosen while a branch is under test → refused at the click (`checkout_under_test`), not later by the dev agent.
- (Business) A session resumed in the checkout during a test → refused, one that fixed an earlier pass included; only the last fix's own session goes on, and a reply to it puts the branch back « En correction ».
- The correction's end → its session « Terminé », seen by the queue's tick; Selo Ops registers the branch again itself, a refusal shown on the « À retester » branch.
- The correction on its ticket → a `session` event of reason `test`, the ticket's own session unchanged, so its « Livré » and its review still follow the work's; no ticket of its own.
- What the correction did → its session's recap, read live (`fix`), nothing stored.
- What landed during a test → read from the base branch whenever the checkout's HEAD is a landing entry's branch, taken by Selo Ops or by hand.
- « Changer la branche de base » during a test → refused (`branch_under_test`).
- A session launched into a freed worktree, or with `--worktree {name}` of one → that worktree made again first, and not freed for 60 s nor while that session works.
- The migration reminders → served with the queue (`testQueue.abandoned`), so hidden while « File de test » is off; « C'est fait » by `POST …/test-queue/migrations-done`.
- The demo → nine projects `queue-*`, one per state, on real repositories through this checkout's `landing.mjs`; its launcher does the git work of a fix, an update and a merge in 6 s.
- (Business) The branch under test → always shows its three buttons, even where the mockup drew fewer; an update that stopped adds « Relancer la mise à jour » and frees « Abandonner ».
- (Business) « Tout merger » with an untested migration among its branches → asks first too, every migration named; « Remettre en test » asks again, « Relancer la mise à jour » does not.
- (Business) A « Merge échoué » → no « Tester » on the branches waiting until it is settled, the foot saying so.
- (Business) A held branch that skips its test → keeps « Mettre en file de test » beside « Relire »; its waiting and migration notes hide while it is held.
- The mockup's note on the branch the checkout was on before the test → left out, in no FR.
- Rows and questions name a branch by its worktree, as « File de merge »; the checkout's chip and « Le checkout est sur … » by its real branch.
- The board's tag of a validated branch → « Merging… » from its « Validé » on, « Merge échoué » once failed.
- (Business) « Valider et merger » a branch that skips its test and brings a migration → asks first, as « Merger sans test » does; the session's entry carries `untestedMigrations`.
- (Business) « Abandonner » whose worktree cannot be made again → the branch goes back under test, the reminder and « Bloqué » not set; « Abandonner » again finishes it.
- selo-flow's minimum → 3.28.0: 3.27.0 was released with the launched guided review while this work was built.
- (Business) A guided review launched on a finished branch (#307) → holds it from its test as from its merge, its freed worktree made again for the time of the review; refused with « Sa branche est en test dans le checkout » while the branch is under test.
- The entry's `workSha` → the commit the work's own session registered, kept through updates, fixes and resyncs; without it a fixed branch lost its session, so its recap and its ticket.
- A leftover folder git no longer lists → counts as freed, and is made again or dropped as if missing; a branch registered from the main checkout itself is never settled in it.
- « Tester » → reads the sessions again once it holds the checkout; the limit left: a session launched just before and not in the export yet is not seen.
- An update whose session ended → reads at work the same way until the tick runs the update again, at once; « L'agent ne travaille plus » only when conflicts remain after that.
- A ticket read while its branch lands → keeps the entries as they stood before git said what landed, so it goes from « Review » to « Mergé » without ever reading « Bloqué ».
- « Abandonner » under way → the branch stays under test until its entry is gone, never back among the branches waiting.
- A correction whose session ended → reads at work until the tick registers its branch, never « L'agent ne travaille plus ».
- A merged branch whose entry is gone → no longer read as under test, even before the tick drops its row; not while an entry's file is unreadable.
- The migration reminder → keeps and shows the worktree's name; the branch stays its key.
- `test_failed` → the plugin's own words go to the api's log, as the page says.
- The base branch's files during a test, a shared companion's → its ref's date read in the companion's repository, not under the project's own folder.
- A problem's text → kept while the pop-up is closed and with its refusal, for that branch alone, until the page closes.
- « Valider et merger » on a branch waiting for its test → reads « Valider », its toast and the session's infos naming the « File de test »; a merge kept for after the test says so.

## Stages
1. selo-flow — `feat(test-queue): selo-flow — a registered branch freed, tested in the main checkout and registered again from there`
2. api — `feat(test-queue): api — the project's setting, and each work's choice to be tested or not`
3. api — `feat(test-queue): api — the queue read, worktrees freed, untested branches held from every merge`
4. api — `feat(test-queue): api — Tester with its update, Validé and its merge, then the following ones`
5. api — `feat(test-queue): api — problem, abandon and relaunch, checkout sessions refused, landed work read from the base branch`
6. web — `feat(test-queue): web — the setting, and the switch at launch, on the ticket and in the session's head`
7. web — `feat(test-queue): web — File de test, its dialogs, File de merge and the board's tags`

## Tests
- Every git test runs in temporary repositories (`realpathSync.native`), a bare `origin` whose refs never move; never the Kookiz checkout, ports 3900 to 3902 nor the desktop app.
- selo-flow: attached, `.selo/` clone, vault with each `planning`: free (dirty project or companion, live session, foreign lock), restore, test (dirty, new and carried files, wrong branch, update, conflict, second run), untest (dirty, mid-merge), add and resync from the checkout keeping name, message and `Spec:` ids, land after an untest, resync with no worktree, prune untouched; the two `manifest.mjs` identical.
- api (2): default, saved, « Non » during a test, plugin too old, user file untouched; choice from the ticket, the session, a child, unset, changed late.
- api (3): order, held, freed later, not orphan; each way to merge refused; untested with a migration under « Seul quand rien n'attend »; mode switched off; off, answers as before.
- api (4): each refusal leaves the checkout untouched; conflict then test; « Validé » under both « Merge » values, on a moved branch, its launch failing; merge failed, relaunched, tested again; untested ones before the next test; restart of Selo Ops in each state; two clicks.
- api (5): correction with and without a ticket, stopped, asking a review; abandon with and without a migration, mid-update; relaunch on the same branch; launches and replies refused, agents allowed; a changelog entry on the tested branch never reads « Mergé »; the demo holds one project per state.
- web: the switch's places, texts and disabled states; the block per state; waiting list ranks and reasons; dialogs; counts; nothing shown while off.
- browser (demo): at 1280 px and 360 px, both themes: the setting, launch choices, test with a migration, dirty checkout, problem then retest, « Validé » then the next one, abandon and reminder, « Sans test » with a migration, compared with the mockup.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — api
- [x] Stage 3 — api
- [x] Stage 4 — api
- [x] Stage 5 — api
- [x] Stage 6 — web
- [x] Stage 7 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
