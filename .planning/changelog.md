# Changelog

What changed in the application, for someone who reads no spec. One entry per piece of work that reaches the base branch, written by the work's last commit; never edited afterwards. One heading per version, newest first: `## {MAJOR.MINOR} — {YYYY-MM-DD}`, the version a landing gives (CLAUDE.md, « Versioning »), its entries under it, newest first; a work in a worktree keeps its entry in its own fragment, `.planning/changelog.d/{worktree}.md` (entry lines only), until its landing folds it here. Format: `- {Added|Changed|Fixed} — {one or two sentences from the user's side: what they can now see or do}.`, then ` ([blueprint](blueprints/{file}))` for a blueprint's work.

## 0.59 — 2026-11-20

- Fixed — An orchestrator that Selo Ops stopped to send it its child sessions' news no longer stays « Arrêtée » and closed when the resume fails or Selo Ops restarts meanwhile: it stays resumable and the news is sent again a minute later instead of being lost.

## 0.58 — 2026-11-20

- Added — A stopped session (« Arrêtée ») gets « Reprendre » in its detail: it opens the reply pre-filled with « Continue. » and resumes the same conversation in the background, in its folder, even once Claude Code closed it.

## 0.57 — 2026-11-20

- Added — With a session and the Dashboard Projet both open, two tabs above the detail swap between them in one click or with Ctrl + Tab (set in Réglages › Raccourcis), each keeping its scroll, segment and draft.

## 0.56 — 2026-11-20

- Changed — A landing session now reads « Merge {worktree} » wherever a session title shows, notifications included, and when it is a session's only sub-session it sits right under that session's row on its card, as one compact line with no fold.

## 0.55 — 2026-11-20

- Added — The multi-action input of the dev agent, an orchestrator and the Dashboard Projet offers « Libre »: the text goes to the agent as a plain conversation, which answers it without starting any work.

## 0.54 — 2026-11-20

- Changed — Archiving a session on Sessions live also archives its finished merge sessions, and unarchiving it brings them back; a merge still running stays in the list.

## 0.53 — 2026-11-20

- Fixed — In the Dashboard Projet's « File de merge », each waiting entry now reads on two steady lines, its worktree and « en attente » first, its subject below, instead of the tag jumping from line to line.

## 0.52 — 2026-11-20

- Changed — On Sessions live, each project's block now has a header band in the colour of its new logo (its initials on a colour of its own), the sessions sit on lighter cards, and « Fermées » and « Archivées » take the same look in grey, each row showing the project's small logo. A click on a project's logo lets you change its initials, background and text colour, the same on every device.

## 0.51 — 2026-11-20

- Added — A PR's detail in the Dashboard Projet opens its changes in the diff explorer, with « Ouvrir dans l'explorateur » or a click on a file's path, and Échap brings you back to the detail as you left it.

## 0.50 — 2026-11-20

- Added — Selo Ops' logo is now a robot chip, and the browser tab's icon, the tray icon and the taskbar button show the sessions' state at a glance: a question waiting, agents at work, a job just finished (for 10 minutes), or at rest. ([blueprint](blueprints/2026-11-20-logo-states.md))

## 0.49 — 2026-11-20

- Changed — The « Récap » card at the top of a PR's detail and of its developer and landing sessions is now a green box.

## 0.48 — 2026-11-20

- Fixed — A session « Commit à valider », a dev agent's child among them, now wears a « Oui, commit » button in the session list, on its card and in its parent's « Sous-sessions »: one click validates the commit without opening the session nor Claude.

## 0.47 — 2026-11-20

- Added — The Dashboard Projet gets a « Recette » segment: launch a free 30-minute recette or, from the multi-action input, a targeted one; each recette tests the app in a browser on its own and reports its checks OK, KO or Bloqué, and a KO check can be handed to the dev agent for a fix. ([blueprint](blueprints/2026-11-20-qa-tester.md))

## 0.46 — 2026-11-20

- Added — A PR's detail in the Dashboard Projet, and the detail of the session that developed it or merged it, now open on a « Récap » card: the work's changelog entry, its developer session's final recap, its files and lines changed, and links to the PR, the dev session and the merge session. ([blueprint](blueprints/2026-11-20-recap-card.md))

## 0.45 — 2026-11-20

- Changed — The Sessions live list shows each session tree as one compact card, a thin line between its rows, and lays its rows out by the list column's own width: widen the list beside an open session or the Dashboard Projet to see every detail in aligned columns, its buttons always shown from 900 px.

## 0.44 — 2026-11-20

- Changed — A work developed in a worktree now keeps its changelog entry in a file of its own, folded into the changelog when it is merged, so two works merged one after the other no longer conflict on the changelog; every merge now gives a minor version with no question, a major one only when asked. Its entry shows in its PR detail even when it was not passed to the merge. ([blueprint](blueprints/2026-11-20-changelog-fragments.md))

## 0.43 — 2026-11-20

- Changed — The sessions and projects pages load faster: Selo Ops no longer re-reads the whole export on every refresh, and projects whose worktree or folder was removed no longer slow it down.

## 0.42 — 2026-11-20

- Added — The Dashboard Projet's « PR » segment now lists the landed works under « Validées », and a PR's detail, open or landed, shows each changed file with its lines added and removed and its diff (big files and lockfiles folded at first); a click on a Journal entry's hash now opens that detail instead of copying it. ([blueprint](blueprints/2026-11-20-pr-detail.md))

## 0.41 — 2026-11-20

- Fixed — The desktop app's « Build » mode starts again when another program listens on port 3000 over IPv6 (an Angular or Vite dev server of another project): it now opens Selo Ops on http://127.0.0.1:3000 instead of reporting the port as taken; the web dev server's API proxy no longer reaches that other program either.

## 0.40 — 2026-11-19

- Added — The Dashboard Projet's « PR » segment now shows the merge queue: the merge running now with a link to its session, then the works ready to merge, oldest first, marked « en attente » in mode Auto or with their merge buttons otherwise; two merges can no longer start at once for a project.

## 0.39 — 2026-11-19

- Added — Each entry of the Journal now shows its landing commit's short hash (a click copies it) and « Session », which opens the session that developed the work in Sessions live, older entries included, when they are found.

## 0.38 — 2026-11-19

- Added — Under « Ce qui est attendu » of a dev agent or an orchestrator, and at the top of the Dashboard Projet, one text box now offers four actions: « Dev maintenant » replies to the session, « Idée » notes the text in the project's ideas, « Bug » hands its fix to the project's dev agent and « À faire » adds it to the to-do list; « Ajouter une sous-session » moves into the « … » menu. ([blueprint](blueprints/2026-11-19-multi-action-input.md))

## 0.37 — 2026-11-19

- Fixed — In a session's conversation, a message that ends with « Job done » no longer shows the commit message before it as an amber « Commit à valider » block: the commit is already made, so it stays an ordinary code block with « Copier ».

## 0.36 — 2026-11-19

- Added — Each project's Dashboard Projet now has an « À faire » list: add, edit and delete to-do items, each sized S to XL with an estimated duration by Claude (or by you), launch one through the project's dev agent with « Lancer un dev », and turn an idea into a to-do item with « Convertir en à-faire ». ([blueprint](blueprints/2026-11-19-todo-list.md))

## 0.35 — 2026-11-19

- Changed — A merge session now shows in Sessions live under the session that developed the work it lands, when Selo Ops finds it; the dev agent that started the merge still follows it and is told of its progress.

## 0.34 — 2026-11-19

- Changed — A session's context gauge now measures its context against the auto-compact threshold you set for its model in Claude Code's settings (`modelSettings`), so an Opus session compacting at 400 k shows 75 % at 300 k instead of 30 %; a model with no threshold keeps the 200 k or 1 M window.

## 0.33 — 2026-11-19

- Fixed — An orchestrator started by another one, such as the dev agent, is no longer archived when it reaches « Job done » after you read it: it stays listed, still receives its children's news and carries on with its plan; a child that launched sessions of its own leaves the list only once they have.

## 0.32 — 2026-11-19

- Fixed — A bug analysis started from « Faire un retour » « Bug » now explains each new bug (its id, what goes wrong, its cause, its consequences) before asking whether to hand its fix to the dev agent, and does not repeat that explanation after the answer.

## 0.31 — 2026-11-19

- Added — In Selo Ops' own Dashboard Projet, a « Bugs » segment lists the open bugs and launches a bug's fix from its detail; on the Bugs page, each open bug's row offers « Lancer » to hand its fix to the dev agent without opening it. ([blueprint](blueprints/2026-11-19-launchable-bugs.md))

## 0.30 — 2026-11-19

- Added — In Sessions live, each session shows how full its model's context window is, as a small gauge and a percent in its row, compact row, card and detail, turning amber beyond 70 % and red beyond 90 %; hovering it gives the exact count and the window's size.

## 0.29 — 2026-11-19

- Changed — In Sessions live, the « Dashboard Projet » opens in the place of the session's detail, over the open session or in its place when none is open, so the list of sessions stays in sight on the left; on the Projects page it still opens as a window over the page.

## 0.28 — 2026-11-19

- Changed — The bug monitor and the orchestrators, dev agent included, wake only for what asks them to act, a burst of events reaching them as one message after 30 s of calm (2 min at most); the bug monitor starts fresh once its context passes 150 000 tokens, or each day after 04:00, while idle.

## 0.27 — 2026-11-19

- Changed — The Atelier is now called « Dashboard Projet » everywhere in the interface: its button in Sessions live, its window's title, its tooltips and its loading and error texts.

## 0.26 — 2026-11-19

- Changed — The task queue is gone: every session the dev agent or you launch starts at once, with no parallel limit; the Atelier opens on « PR » again, an idea goes to the dev agent with « Confier au dev », and no session waits « En file » any more. ([blueprint](blueprints/2026-11-19-remove-task-queue.md))

## 0.25 — 2026-11-19

- Changed — Bug fixes, tasks and ideas now go to the project's dev agent, which launches them through its task queue: past « Tâches en parallèle » its sessions wait « En file », shown with their position under it in Sessions live and in the Atelier's « File »; every other session still starts at once. ([blueprint](blueprints/2026-11-19-session-queue.md))

## 0.24 — 2026-11-18

- Fixed — An orchestrator relaying a child's question no longer stays « Attend ta réponse » once you answered in the child itself, even when the orchestrator asked through Claude Code's dialog: it reads « Tour terminé », its question gone.

## 0.23 — 2026-11-18

- Added — The Atelier has a « File » of tasks per project: type a request, or put an idea or an open bug in it, and Selo Ops starts them one after the other, each in its own worktree, as many at once as « Tâches en parallèle » allows; the merges of a project run one at a time. ([blueprint](blueprints/2026-11-18-task-queue.md))

## 0.22 — 2026-11-18

- Changed — What the app called « landing » now reads as pull requests and merging: the Atelier's « PR » segment with « Merger » and « Lancer le merge », the Projects « PR » tile, « Prêt à merger » and « Mergé par » on a session, the « merge » type of work, and the settings and help texts. ([blueprint](blueprints/2026-11-18-pull-request-rename.md))

## 0.21 — 2026-11-18

- Added — Choose the model of the sessions Selo Ops launches: « Modèle des sessions » and « Modèle des orchestrateurs » in Réglages (Opus by default, or « Selon Claude Code »), a « Modèle » choice in the launch recap and in « Faire un retour » « Autre », a model per agent on its row; each session row and card now shows its model (Opus, Sonnet, Haiku, Fable). ([blueprint](blueprints/2026-11-18-session-model.md))

## 0.20 — 2026-11-18

- Fixed — In the « Nouvelle session » window, « Avancé », the « Changer quelque chose » (fastlane) choice now offers « Nouveau worktree », on by default, so a fastlane, such as a bug fix launched as one, runs in a worktree of its own instead of the shared checkout.

## 0.19 — 2026-11-18

- Changed — In Sessions live, a sub-session launched by an orchestrator, a dev agent or the bug monitor no longer disappears as soon as its job is done: it stays listed under its parent until you have opened it and left its detail, then it is archived.

## 0.18 — 2026-11-18

- Fixed — In Sessions live, the usage quotas no longer vanish when Claude refuses to give them for a while (too many requests): the last ones read stay shown, and Claude is asked at most every 5 minutes.

## 0.17 — 2026-11-18

- Fixed — In Sessions live, the dev agent and the bug monitor no longer look like work waiting on you: one switched off or stopped reads « En pause » and no longer counts « à traiter », and one whose turn ended reads « En attente » instead of « Tour terminé »; a push or desktop notification no longer fires for those states, except a dev agent's own « Me notifier ».

## 0.16 — 2026-11-18

- Changed — In the Atelier, the project's journal now sits in a column on the right, beside « À lander » and « Idées », instead of a segment of its own; fold it into a narrow strip when you need the room, unfold it again, and it stays as you left it.

## 0.15 — 2026-11-18

- Fixed — The bug monitor no longer shows up as a sub-session of the project's dev agent, even one relaunched before the earlier fix: it stays a session of its own in Sessions live, and is never archived with the dev agent's finished children.

## 0.14 — 2026-11-18

- Fixed — The bug monitor and the dev agent no longer wake each other in an endless loop: the dev agent is no longer told when the bug monitor, its child, ends a turn.

## 0.13 — 2026-11-18

- Changed — In Sessions live, each project's dev agent stands out with its own blue stripe, sub-sessions hang from their parent by guide lines, a landing shows the version it produced, and every project block keeps its « + », « Agent dev » and « Atelier » buttons even with a session open; the Atelier gains a « Journal » of the project's changelog. ([blueprint](blueprints/2026-11-18-list-readability.md))

## 0.12 — 2026-11-18

- Fixed — A relaunched bug monitor no longer shows up as a sub-session of the project's dev agent: it stays a session of its own.

## 0.11 — 2026-11-18

- Changed — The Atelier of a project now opens in a window over the page you are on (Projects or Sessions live), instead of taking you to another page; closing it brings you back exactly where you were.

## 0.10 — 2026-11-18

- Fixed — The bug monitor and a « Faire un retour » « Bug » analysis now report only bugs of Selo Ops or selo: while watching a session of another project, they never list a defect of that project's own application, and a retour about one gets an explanation instead of an entry.

## 0.9 — 2026-11-18

- Changed — A landing no longer asks for the version: it is the minor, except for a big feature (a blueprint's work), which still asks. The landing session and the session it lands show the version the landing gives (« Version v0.8 prévue » until the landing wrote it).

## 0.8 — 2026-11-18

- Added — The Atelier's « Lancer le landing » starts the landing of a ready worktree right from its entry, even in a project with no dev agent; it stays disabled once that landing is started.

## 0.7 — 2026-11-18

- Changed — The version in the header is now the one the running API started with, so it tells what actually runs; when the interface was built with another version, both show (« v0.5 · interface v0.2 »).

## 0.6 — 2026-11-18

- Added — A bug's « Lancer la correction » in a conversation gets a chevron to open the fix in « Nouvelle session… » first; that window now has an « Agent » choice (« Aucun », the project's dev agent or bug monitor) to start the session under an agent, an inactive agent offered for activation, and a bug's fix stays locked under the bug monitor.

## 0.5 — 2026-11-18

- Fixed — A turn started by another session’s message no longer shows an empty request: the session reads « Message de la session « nom » : … », in its list and its conversation.

## 0.4 — 2026-11-18

- Fixed — A piece of work launched into a project that has a dev agent (from an orchestration of a suite, for example) now shows under that dev agent, not as a free session in the project's folder.

## 0.3 — 2026-11-18

- Fixed — A sub-session of an orchestrator or of the bug monitor that finishes in a worktree not landed yet now stays listed in « Job done », so you can still land it from the list; it is archived once its work has landed.

## 0.2 — 2026-11-18

- Added — The header shows the app's version beside « SELO OPS » (« v0.2 »); each landing of a work on the base branch raises it, and a project's « Journal des changements » shows the version of each day.

## 0.1 — 2026-10-27 to 2026-11-18

### 2026-11-18

- Changed — « Questions » offers « Imprévus » between « Aucune » and « Métier », in « Réglages », in a project's « Réglages selo » and in « Nouvelle session »: selo goes to the end without asking and stops only on a business choice it did not foresee.
- Added — In the conversation of the bug monitor and of a « Faire un retour » analysis, each bug it noted now shows « Lancer la correction » under the message that notes it: one click starts the fix at once, in fastlane in its own worktree, and the bug turns « lancé ».
- Fixed — When you answer a sub-session's question directly in Selo Ops, the orchestrator that relayed it no longer stays on « Attend ta réponse » with that question: it shows « En cours » while the sub-session works again.
- Fixed — In a project's « Atelier », an entry whose worktree git still has no longer reads « Orphelin » when Sessions live lost track of it, so it can be landed; « Lander » asks the dev agent once and marks the entry « Demandé à l'agent dev », an entry already asked about before the project switched to « Auto » still lands, and « Ouvrir le worktree » opens only the worktree's own folder.
- Fixed — A project's own selo settings file that is a symbolic link is no longer followed, and creating it in a checkout where git does not ignore it now says so under the project's selectors; the help teaches « --questions » and the « Manuel · Supervisé · Auto » mode instead of the old switches.
- Added — Each project has an « Atelier »: the worktrees whose work waits to land, with their status, details and a « Lander » that asks the dev agent to land them, and the ideas noted, each started as a new session with « Lancer ». Sessions live opens it from a project's header, shows the « landing » sessions in cyan and says in a session's detail whether its work is ready to land, landing, landed or failed. ([blueprint](blueprints/2026-11-18-workbench.md))
- Changed — « Réglages » now sets a « Mode » (Manuel, Supervisé, Auto: which commits and landings wait for your yes) and « Questions » (Aucune, Métier, Toutes) in place of the three switches, your old choices carried over; each project can override both under « Réglages selo » on its view, and « Nouvelle session » presets « Questions » from the project it starts in. ([blueprint](blueprints/2026-11-18-selo-mode.md))
- Fixed — In « Nouvelle session », a double click on « Lancer » (or Entrée in the name field plus a click) now starts one session, not two identical ones; the same holds when a bug's fix is launched from « Bugs ».
- Changed — The Claude usage quota rings beside the search of « Sessions live » now take a colour by how full they are: green under 70 %, amber from 70 %, rose from 90 %.
- Fixed — In Sessions live, a session's context size (« ctx 142 k » on its row, « Contexte » on its card) no longer disappears while Claude works after a skill or a long prompt: it stays shown until the next call updates it.
- Fixed — When a session rebases its worktree's branch, « Sessions live » now lists the commits as they are after the rebase, not their old hashes.
- Fixed — In « Nouvelle session », removing the free session's exchange (« Retirer », or picking another project) now also empties the prefilled « Mets en œuvre ce que l’échange a conclu », so a session never starts on a request that points to an exchange it did not get; a request you rewrote stays.
- Added — When a session of a project finishes its work committed on a worktree's branch not yet merged, whoever started it (you, the bug monitor, an orchestrator, the « Agent dev »), the project's « Agent dev » is now told to land it on the base branch on its own: you no longer have to ask, and a conflict or a dirty file still comes back to you.
- Fixed — The bug monitor no longer gets a session's « Job done » a second time when that session gets a message without a new turn finished: each « Job done » reaches it once.
- Added — On « Bugs », « Ouvrir le dossier » opens the folder holding the bug files in the file explorer, and « Supprimer », after a confirmation, deletes a bug for good, its file included.
- Fixed — « Orchestrer la suite » now hands the free session's exchange to the new session whatever card you pick (« Rapide », « Prendre le temps », « Question / recherche »…), not only « Plusieurs sujets »: the foot shows « + échange de la session libre », and the free session shows under the new one.
- Changed — The Claude usage quotas beside the search of « Sessions live » are now two small ring gauges with their share, more compact; their reset time shows on hover.
- Changed — In Sessions live, the bug monitor is now named « selo-ops/bug-monitor » and each project's dev agent « {project}/dev » (« selo-ops/dev », « kookiz/dev »), so you tell at a glance whose agent a session is; agents already running take their new name on their own, a name you gave them being kept.
- Added — Beside the search of « Sessions live », now narrower, your Claude usage quotas: the share of the 5-hour limit and of the weekly limit already used, each with when it resets; they stay hidden whenever Claude cannot be read.
- Added — Each session's row and card on « Sessions live » now show its current context size (« ctx 142 k »), the exact count on hover.
- Changed — On « Bugs », a bug has a single « Lancer la correction » button (« Envoyer au moniteur » is gone): its window opens pre-filled, selo choosing the lane in a new worktree, every choice still yours to change, and the fix then shows under the bug monitor in Sessions live.
- Fixed — On Sessions live, an agent whose session is still open but hidden by a filter or a search no longer shows up as an « Agent dev · Fermé » row: it is hidden like any other session.
- Changed — On Sessions live, a parent session such as an « Agent dev » no longer lists its archived sub-sessions under it: its row shows « {N} archivées », a click shows them again (« Masquer les {N} archivées » hides them), and until then they sit in « Archivées » at the bottom.
- Added — In Sessions live, each project's « Agent dev » and the bug monitor have buttons to disable, enable and reset them: a disabled agent is stopped and left alone until you turn it back on, a reset starts it over in a fresh session, and its row stays in place, « Désactivé » or « Jamais lancé », whatever its state.
- Fixed — A bug's « Lancer la correction » again opens on « Confier à l'agent » in a new worktree: selo picks the lane of the fix and runs it on its own, instead of always forcing the fastlane.
- Changed — The « Nouvelle session » window's « Simple » mode now offers « Réfléchir » (« Question / recherche », « Me faire challenger ») and « Développer » (« Rapide », « Prendre le temps », « Maquetter d'abord », « Plusieurs sujets »), with « Autonome » and « Nouveau worktree » switches on by default; an orchestrator, the « Agent dev » included, gets « Ajouter une sous-session », which opens that window and starts the session under it.
- Added — When a « Bug » feedback's analysis finds a simple bug (a fix on one page or one component), it asks you « Corriger … directement en fastlane ? »; on « Oui » the fix starts in its own worktree, under the bug monitor in Sessions live, and the bug turns « lancé ».
- Changed — On Sessions live, a project's « Agent dev » now reads « agent » as its type of work, like the bug monitor, instead of « orchestrateur », in its row, its card and its detail; the other orchestrators keep « orchestrateur ».

### 2026-11-17

- Added — Each project block in Sessions live has an « Agent dev » button: it opens that project's dev agent, a « dev » orchestrator kept for good and always pinned first, or starts it; it starts each subject in its own worktree with the right lane, lands the finished work itself unless you asked to see it first, and keeps reporting to you even after Claude Code closed it. ([blueprint](blueprints/2026-11-17-dev-agent.md))
- Changed — « Faire un retour » « Bug » now starts its own analysis session right away, shown as a sub-session under the bug monitor in Sessions live, so you can follow each feedback you send; while the monitor has not started yet, the send is refused with its reason. ([blueprint](blueprints/2026-11-17-bug-feedback-monitor.md))
- Fixed — A session you answered from Selo Ops no longer stays « Arrêtée » once the reply resumed it: it shows its real state again, « Job done » included, even when Claude Code carries on in the same run.
- Changed — On Sessions live, the session rows, their sub-sessions and the project blocks are tighter: less padding, smaller gaps and a shorter indent, so more sessions fit on the screen with the same content.
- Changed — On Sessions live, the bug monitor's type of work now reads « agent » instead of « libre », in its row, its card and its detail.
- Fixed — After a `/clear` in the bug monitor, the session that goes on stays the bug monitor: same name, still pinned at the top with its bug count, its sub-sessions under it, and it keeps getting the sessions to analyse; no second monitor starts. ([blueprint](blueprints/2026-11-17-bug-monitor-clear.md))
- Changed — In a session's detail on Sessions live, « Analyser le bug » becomes « Faire un retour »: you choose « Bug » to send the session to the bug monitor as before, or « Autre » to start a new session on the same project with your feedback and a reference to the original session.
- Changed — The bug monitor now writes every bug in French, its fix prompt included, which says what goes wrong, where and what the fix must achieve, even after an English session; the « Bugs » page words its failures in French, « erreur inconnue » when it has no words for one. ([blueprint](blueprints/2026-11-17-bug-french.md))
- Added — The « Bugs » page now searches and filters bugs by status, sets a bug's status by hand, and launches its fix in Selo Ops through « Nouvelle session »; the « Bugs » tab and the bug monitor's session show the count of open bugs, and « Debug » is gone. ([blueprint](blueprints/2026-11-17-bug-monitor-count.md))
- Added — A session's detail on Sessions live has « Analyser le bug »: it sends the session to the « Moniteur de bugs » with an optional note on what goes wrong, whatever the session's state, and the bugs the monitor finds there show in « Bugs ». ([blueprint](blueprints/2026-11-17-session-bug-analysis.md))
- Changed — When you ask an orchestrator about a subject one of its sub-sessions already carries, it now takes that sub-session back (a reply to it, or a relaunch on its worktree) instead of starting a new one.
- Changed — On Sessions live, the bug monitor is now named « bug-monitor » and always stays pinned at the top, first in its group and its project, with a bug icon and its own coloured stripe; its pin cannot be removed and it never sends a « Me notifier » notification. ([blueprint](blueprints/2026-11-17-bug-monitor-session.md))
- Changed — On Sessions live, an orchestrator or the « Moniteur de bugs » whose sub-sessions still work now reads « En cours » instead of « Tour terminé » or « Job done », and its « Job done » notification comes only once they stop working. ([blueprint](blueprints/2026-11-17-orchestrator-activity.md))
- Added — The launch recap of « Nouvelle session » has a « Nom (facultatif) » field: the name you type there becomes the new session's title on Sessions live from its start, so you no longer rename it once listed; left empty, the session starts named after its request as before. ([blueprint](blueprints/2026-11-17-session-name.md))
- Changed — A free session you start an orchestrator from now shows under that orchestrator as one of its sub-sessions, and every child's detail reads « Sous-session de {title} ». ([blueprint](blueprints/2026-11-17-free-session-embed.md))
- Added — A « Bugs » tab lists the bugs the « Moniteur de bugs » noted, newest first, each with its status, project and age; a bug's detail shows its description, evidence and fix prompt with a link to the session it was found in, and « Envoyer au moniteur » has the monitor start a fix session for an open bug, in a new worktree of its project, shown under the monitor in Sessions live. ([blueprint](blueprints/2026-11-17-bugs-screen.md))
- Changed — On Sessions live, « Épingler » replaces « Marquer comme importante »: a pinned session now comes first in its list, its group and its project, and keeps its « Me notifier » switch; your existing flags become pins. ([blueprint](blueprints/2026-11-17-session-pin.md))
- Changed — An orchestrator's title on Sessions live now stays the request you launched it with, an orchestrator started from a free session's exchange included, instead of becoming your latest short reply (« oui », « go »); orchestrators launched before this change keep their former title.
- Fixed — An orchestrator that needs your answer before going on now asks it as a question, so Sessions live shows it « Attend ta réponse » instead of « Tour terminé » with « Rien d’attendu ».
- Added — On Sessions live, a session working in a worktree whose app is running (a test or a run of the app) shows the slot number beside its fir tree, « Slot {n} » on hover, so you know on which ports that worktree's app answers. ([blueprint](blueprints/2026-11-17-try-slot-badge.md))
- Added — The « Nouvelle session » window has a « Libre » card for a plain question or exchange, with no selo skill nor orchestration; and a free session's detail has « Orchestrer la suite », which starts an orchestrator that receives what the exchange said, so that what you settled there becomes work without restating it. ([blueprint](blueprints/2026-11-17-free-session.md))
- Fixed — The « Moniteur de bugs » title on Sessions live now stays your last message to it instead of turning into « Selo Ops : de nouvelles sessions « Job done » à analyser » each time Selo Ops sends it finished sessions.
- Added — « Réglages › Lancement » has a « Moniteur de bugs » switch (usable once « Lancer les sessions en CLI » is on): Selo Ops then keeps one background session, always the same, that analyses every session reaching « Job done » and notes the bugs it finds in a bug list; it shows in Sessions live and you can talk to it anytime. ([blueprint](blueprints/2026-11-17-bug-monitor.md))
- Fixed — An orchestrator's title on Sessions live now stays your request instead of turning into « Selo Ops : du nouveau dans tes sessions enfants… » each time Selo Ops tells it about its sub-sessions; its « Déroulé » still lists those messages.
- Fixed — A session an orchestrator starts now keeps its accented letters (é, è, ê) in its request and title instead of « � » diamonds; sessions already started keep their diamonds, which came in with their request.
- Changed — In a session's detail on Sessions live, « Écran » is now a tab after « Conversation », filling the panel, instead of a folded section at the bottom of « Détails »; « Voir l'écran » opens that tab, and « Conversation » stays the tab shown by default.
- Fixed — Sub-sessions an orchestrator starts stay nested under it on Sessions live again: a second Selo Ops API started on the same checkout now stops at once instead of silently losing the links it recorded.
- Changed — The « Nouvelle session » window now opens on « Confier à l’agent », with « Orchestrer » beside it and « Je reste là » smaller below; a request runs in a new worktree of its own by default, so several subjects move in parallel, « Mode auto » is on the first time, and an orchestrator starts each subject in its own worktree. ([blueprint](blueprints/2026-11-17-new-session-window.md))
- Changed — « Dicter » now transcribes about twice as fast with a CPU build of whisper.cpp, Whisper using every processor thread; pointing « Programme whisper.cpp » at a CUDA or Vulkan build makes it near instant.
- Changed — While « Dicter » records, its button now turns rose with a pulsing ring and shows your microphone's live level in moving bars beside the time elapsed; during « Transcription… » its icon breathes until the text arrives.
- Changed — On Sessions live, an orchestrator now reads « orchestrateur » in violet as its type of work, in the list, the cards, the detail and its « Déroulé de la session », instead of « libre ».
- Fixed — « Dicter » no longer fails without a word when the browser cannot start the recording: the field now says « Transcription impossible, réessaie. » and the microphone is released.
- Fixed — An orchestrator you stop with « Arrêter » now stays stopped: Selo Ops keeps its sub-sessions' news and tells it only once you have resumed it yourself and it can take a message again.
- Added — An orchestrator now hears of its sub-sessions by itself: when one finishes, ends its turn, stops, or waits on your answer, permission or commit, Selo Ops tells the orchestrator once it is free, and it sums up for you what is done and what waits on you. ([blueprint](blueprints/2026-11-17-orchestrator-events.md))
- Changed — The « Vérificateur » worker is gone: « Réglages › Lancement » no longer shows « Worker de vérification », and its past sessions now show as ordinary sessions, without « Exécutions précédentes »; archive or clear them as any other. ([blueprint](blueprints/2026-11-17-remove-worker.md))
- Changed — Dictation now transcribes on this machine with your own Whisper model: in « Réglages › Dictée », give the full path of whisper.cpp's program and of your ggml model instead of an OpenAI key; the audio never leaves the machine, and a path to no file is refused. ([blueprint](blueprints/2026-11-17-local-dictation.md))
- Changed — An orchestrator now passes your answers on to its sub-sessions: tell it your answer to a sub-session's question or permission, or your reply to one whose turn ended, and it sends it there, only to its own sub-sessions and only what you said.
- Added — Every page shows an amber banner under the header while the latest rebuild of the API, the interface or the desktop app was skipped for an install or failed, with since when and the command to copy that unblocks it; it goes once that part builds. A skipped interface now rebuilds once `npm ci` has run, instead of waiting forever. ([blueprint](blueprints/2026-11-17-build-pending.md))
- Fixed — On Sessions live, when the settings cannot be read because the API is unreachable, the disabled « Nouvelle session » buttons now say « API injoignable » on hover instead of asking to turn the CLI mode on.
- Fixed — On Sessions live, « Nouvelle session » no longer stays disabled when the Windows app opens before the API is up: the settings are read again every 5 seconds until they load, no reload needed.
- Changed — A finished sub-session started in the background by an orchestrator or the « Vérificateur » is now stopped when Selo Ops archives it, as « Archiver » does, instead of staying open in Claude Code; it reads « Arrêtée » under its parent.
- Changed — On Sessions live, the « Vérificateur » shows as one session, its newest run, instead of piling its past batches up in the list and in « Archivées »; its centre lists them under « Exécutions précédentes », each opening with a click. ([blueprint](blueprints/2026-11-17-worker-runs.md))
- Added — On Sessions live, a session started for another one (from « Action suivante » in a new session, by the « Vérificateur » or by an orchestrator) shows right under it as a sub-session, folding with « {N} sous-sessions », and the parent ranks by its most urgent child; « Sous-sessions » and « Lancée par » link them in the detail. « Nouvelle session » › « Avancé » offers « Orchestrer »: one session you talk to, which starts each piece of work as a sub-session, whose finished ones archive themselves. ([blueprint](blueprints/2026-11-17-sub-sessions.md))
- Added — Every text field on several lines (a reply, an answer to a wait, a new session's request, a question to a project) has a « Dicter » microphone: speak, and the text heard is put at the cursor for you to read before sending; it needs your OpenAI key, saved in « Réglages » › « Dictée ». ([blueprint](blueprints/2026-11-17-dictation.md))
- Changed — On Sessions live, the « Vérificateur » now shows under the title « Worker Vérificateur », its request under it, instead of its long first prompt, archived past workers included; you can rename or clear it like any other name. ([blueprint](blueprints/2026-11-17-worker-name.md))
- Added — On Sessions live, an « Action suivante » already launched shows a grey « Déjà lancée » mark saying where and how long ago, and launching it again first asks « Êtes-vous sûr ? », so one click too many never starts the same work twice. ([blueprint](blueprints/2026-11-17-next-launched.md))
- Added — « Réglages » › « Lancement » holds « Worker de vérification »: while it and « Lancer les sessions en CLI » are on, a background « Vérificateur » session reads the sessions that end in « Job done » or « Arrêtée », and asks you on your devices which Selo Ops fixes to launch, each in its own session. ([blueprint](blueprints/2026-11-17-workers.md))
- Added — On Sessions live you can rename a session to find it in the list, launch an « Action suivante » right away in the same session or in a new one, and reach the resume command, the session id and its screen from « Plus d'actions ». ([blueprint](blueprints/2026-11-17-session-actions.md))
- Added — « Réglages » now holds « Lancer pilot en autonome » (`SELO_PILOT`) and « Atterrir les worktrees sans me demander » (`SELO_LAND`) under « Pendant le travail », and the help's « Vos réglages » explains both.
- Changed — Sessions live fits one screen: the header takes one line, and an open session shows in three columns (the compact list, the session and its actions, a panel with « Détails », « Fichiers » and « Conversation » tabs), the conversation rendered as Markdown with its tool calls condensed. ([blueprint](blueprints/2026-11-17-three-column-detail.md))
- Fixed — The installed Windows app now shows why Selo Ops could not start, with « Réessayer », instead of a blank window.
- Changed — « Réglages » now holds « Répondre dans Selo Ops » and the delay questions wait before showing in Claude Code (1, 3, 5 or 9 min 30, or a number of seconds), its sections saying when each setting applies; the header only shows « Réponses dans Claude Code » in amber while the answers go back to Claude Code, a click opening « Réglages ». ([blueprint](blueprints/2026-11-17-answers-settings.md))
- Added — The Windows app takes commands, for you or Claude to drive it without the tray: `selo-ops.exe --restart` restarts what it started, `--mode build` or `--mode dev` switches its mode, without bringing its window to the front.

### 2026-11-16

- Changed — A session's waiting questions are easier to answer in its detail: several questions show one at a time, as slides with a tab per question ticked once answered, a choice moving on to the next one; short options sit side by side as buttons, and « Autre réponse… » unfolds the free text only when you want it, so a single question is just buttons to tap.
- Added — Selo Ops can run as a Windows app of its own on the host machine: its window shows the same pages, its icon in the notification area carries the count of sessions « à traiter » and a menu (mode « Build » or « Dev », restart, start with Windows, quit), and a session that needs you raises a Windows notification that opens it. ([blueprint](blueprints/2026-11-16-desktop-app.md))
- Added — On « Live », « Sélectionner des sessions » lets you tick many sessions and archive them all at once, after one confirmation that sums up what would need a check (unfinished, noted, flagged, CLI sessions stopped first).
- Added — A session you launch from Selo Ops now shows in the list at once, « Démarrage… », and turns amber « Bloquée au démarrage » when it has not started after 30 s (a dialog of Claude Code waiting at the PC): you see its « Écran » and can « Arrêter » it, until the session really starts and takes its place. ([blueprint](blueprints/2026-11-16-launch-visible.md))
- Changed — Questions and permissions are now answered in Selo Ops by default: the header switch is renamed « Répondre dans Selo Ops », on unless you turn it off (amber while off), and each waiting question or permission has « Répondre dans Claude Code » to send it back to Claude Code's own dialog at once. ([blueprint](blueprints/2026-11-16-answers-first.md))
- Added — The detail of a running CLI session now has « Écran »: what Claude Code shows in its terminal, read-only, as plain text laid out as on the screen and refreshed every 5 s while the section is open; folded by default in the side panel. ([blueprint](blueprints/2026-11-16-session-screen.md))
- Fixed — Answering an idle CLI session from its detail now resumes that same session, instead of starting a copy of it beside the original.
- Changed — The « Nouvelle session » window is reworked for the phone: one column, every button and choice large enough to tap, and « Lancer la session » stays in sight above the keyboard while you type; its « WIP » notice is gone.
- Added — « Je suis au téléphone » in the header: while it is on, every session's questions and permissions wait up to 9 min 30 in Selo Ops, shown whole with their time left, and you answer them from the session's detail (an option, your own words, or allow / deny with a message) before Claude Code shows its dialog. ([blueprint](blueprints/2026-11-16-phone-answers.md))
- Added — While « Lancer les sessions en CLI » is on, the detail of a CLI session whose turn ended or that stopped lets you answer it from « Ce qui est attendu »: « Oui, commit », « Continue » or your own words, and the session resumes in the background, phone first. ([blueprint](blueprints/2026-11-16-idle-reply.md))
- Changed — Notifications now reach your phone and your computer even when Selo Ops is closed: tap « Activer les notifications sur cet appareil » under the bell once per device, and the states you check, the flagged sessions and their « Me notifier » switches are the same on every device; a device showing the app on screen stays silent. ([blueprint](blueprints/2026-11-16-web-push.md))
- Added — A session's detail now has « Conversation »: the exchange between you and Claude read from its transcript, the newest at the bottom and updated live, with « Plus anciens » for older messages, pastes folded and each tool call on one line; it works for sessions outside selo too and reads well on a phone. ([blueprint](blueprints/2026-11-16-conversation.md))
- Added — While « Lancer les sessions en CLI » is on, an « Action suivante » gets « Lancer » beside « Copier » (a click on the list's icon opens it too): after a short confirmation giving the command, the folder and the permission mode, it starts the command in a new background session, the session it comes from left as it is. ([blueprint](blueprints/2026-11-16-next-start.md))
- Added — Selo Ops can now be opened from your phone through a private VPN (Tailscale), once you list the machine's VPN name in `SELO_OPS_ALLOWED_HOSTS` (see `docs/phone-access.md`); any other address, and any change sent from a foreign web page, is refused.
- Fixed — A session started from Selo Ops is tied to its real Claude Code session from its launch, so its « CLI » tag and « Arrêter » no longer depend on Selo Ops seeing it run first.

### 2026-10-28

- Changed — A folder with no selo planning (no manifest, no spec, no blueprint) that a session happens to open no longer appears on the « Projets » page, nor in its count or in the « Nouvelle session » project list: its sessions still show on « Live » under its folder's name.
- Added — A session started from Selo Ops, or any Claude Code background session, now shows a small « CLI » tag (« App » for one the desktop app started), opens in the Claude app through Remote Control with « Ouvrir », and can be stopped with « Arrêter »: Claude Code stops it, it reads « Arrêtée depuis Selo Ops » until its next turn, and « Archiver » on such a session stops it first (« Arrêter et archiver ? »). ([blueprint](blueprints/2026-10-28-cli-sessions.md))
- Added — « Nouvelle session » now starts the session for you: once « Lancer les sessions en CLI » is on in « Réglages », « Lancer la session » shows a recap (the project, the folder, the command, a « Mode auto » switch) and starts a Claude Code session in the background with Remote Control on, to follow here or in the Claude apps; while the mode is off, the « Nouvelle session » buttons stay disabled with a hint. ([blueprint](blueprints/2026-10-28-cli-launch.md))
- Changed — The header now shows the Selo Ops logo, the app's icon beside a « SELO OPS » wordmark with « OPS » in the accent colour, in both themes.
- Fixed — The pulsing dot of a session « En cours » now pulses in steps, so an open Selo Ops tab no longer keeps the graphics card busy.
- Fixed — A session whose work a background subagent carries on no longer shows « Tour terminé » after each short exchange you have with it: it stays « En cours » until that subagent finishes.
- Fixed — A session whose turn ended while selo's end-of-turn hook failed to record it no longer stays « En cours » for ever: it shows « Tour terminé » as soon as Claude Code goes idle, and its detail stops counting time there.
- Added — A « Stats » tab shows the tokens your sessions and questions consumed over 7, 30 or 90 days or all time, for every project or one: tiles, a chart per day (per week beyond 90 days) stacked by kind, the split per project, per model and per type of work, and the 10 sessions that consumed the most, each opening its detail on Live. ([blueprint](blueprints/2026-10-28-usage-stats.md))
- Added — On a project, « Demander à Claude » in the « Specs » section asks one question about all the specs at once; every answer now shows the tokens it consumed, each kind on hover; « Résume » is gone, « Explique-moi vite » stays. ([blueprint](blueprints/2026-10-28-ask-claude-specs.md))
- Added — A project's « Blueprints » list is grouped by period (« Cette semaine », « La semaine dernière », the rest of the month, then one folded group per earlier month), and can be filtered by a search on the title and by chips of the pages and domain sheets each blueprint touches; the filters stay in the address.
- Changed — A project's view now counts its closed blueprints (« Terminé » or « Legacy ») out of all in its first tile, « Blueprints fermés », instead of the open ones.

### 2026-10-27

- Added — The projects page can ask Claude about a blueprint, a spec or the whole project: a « Questions » tab on a blueprint's or a sheet's panel offers « Explique-moi vite », « Résume » or a free question, and « Demander à Claude » asks about the whole project; Claude only reads the project, answers in French within a few minutes, and the answers stay until deleted. ([blueprint](blueprints/2026-10-27-ask-claude.md))
- Changed — The « WIP » notice of the « Nouvelle session » window is now amber, so it stands out.
- Added — The « Fichiers modifiés » window has a « Plein écran » button beside « Fermer »: the window then fills the whole screen, explorer and diff side by side over its full width, to read as much code as possible; Échap or the button gives it back.
- Added — The « Nouvelle session » window shows a « WIP » notice under its top line: the window is to be reworked.
- Fixed — The header shows the installed selo plugins again, under their new names « selo-flow » and « selo-feed », and every command copied from the help, « Nouvelle session » and a session's next step reads `/selo-flow:…`. ([blueprint](blueprints/2026-10-27-plugin-rename.md))
- Fixed — A session's « Action suivante » no longer lists the same next step twice when its resume prompt and its done footer give two commands for the same blueprint (build, then pilot): the footer's line shows once, with its summary, and the list, the cards and the detail copy that same command.
- Changed — A session's history, now « Déroulé de la session », shows every prompt of the session, not only the last one: each earlier prompt is a folded line with its time, its request and its duration, opening on its own chapters and subagents; the current prompt's chapters follow, as before.
- Added — A zen mode on Sessions live, by its button at the end of the settings bar or the Z key: the headers and the settings bar give way to a thin strip with the counts, the settings in force as pills you can remove with « × », the refresh time, « Nouvelle session » and the way out; it stays on until you leave it.
- Added — A project's view now shows its changelog as a timeline: one node per day, newest first, each change tagged « Ajout », « Modification » or « Correction » in its own colour, with a link that opens its blueprint beside the page.
- Changed — A mockup validated and committed in a worktree now stays under « Reprendre » in « Nouvelle session » until its worktree lands on the base branch; the help explains `--worktree`, under the lane picked and in each skill's options. ([blueprint](blueprints/2026-10-27-worktree-option.md))
- Changed — A session's « Déroulé du tour » now reads as chapters, oldest first: one bordered block per step in its lane's colour, with its duration and the time spent waiting on you; only the chapter in progress is unfolded, a click opens a past one on its passages and subagents, and the folded heading gives the path of the lanes (« pilot › blueprint › build · Étape 1 »).
- Fixed — In the files window's explorer, the selected file now reads as a softly tinted row, instead of a thin bar that curved into a crescent on its left edge.
- Changed — A session's « Fichiers modifiés » now shows each file's status and lines added and removed, and opens the files in a window of their own, like an editor: an explorer with a filter on the left, tabs and the diff on the right, its lines numbered, unified or side by side, with a bar to jump between its commits.
- Changed — In a session's « Déroulé du tour », the same step repeated in a row now reads as one line, with a pip per pass and its total time; a chevron unfolds the passes, and the subagents sit indented under the step they started in.
- Added — In the sessions list, a session working in a worktree shows a small fir tree; hovering or tapping it gives the worktree's name, its branch and its folder, and the search also finds a session by its worktree's name.
