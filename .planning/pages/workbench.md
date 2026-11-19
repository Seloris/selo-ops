# Atelier

Route: none, a window over the page it is opened from (`?atelier={project id}`) · Domain: `project`, `dev-agent`, `settings`, `app`

A project's workbench: the worktrees whose work waits to land and the ideas noted, so that the person lands the one and starts a session on the other where they already are.

## Header

- **FR-01** — The Atelier is a project's window, opened over the page where the person is (Projects, Sessions live) without leaving it, so that the page stays as it was behind; « Fermer », Échap or a click outside close it, and the address keeps it open (back closes it): its header names the project and its effective mode (« Mode : Manuel », `settings` BR-08), then three segments « File · {n} », « PR · {n} » and « Idées · {n} », the one chosen kept in the address, « File » on opening (an address naming another segment opens « File »), the project's « Journal » beside them on the right (FR-12).

## File

- **FR-13** — « File » lists the project's tasks (`task-queue` BR-02) read again every 5 s: those « En cours » and « À merger » first, then « En file » in their order, then « À voir » and « Mergée », each with its title, its request's first line, state, launcher (« Toi », « Agent dev » or the orchestrator's name, `task-queue` BR-01), origin (« Idée », « Bug », none otherwise), age, its position while « En file » and, once started, its session's state; none says « File vide »; above them « {n} / {N} places » and « Tâches en parallèle », « En pause » or 1 to 5 (`task-queue` BR-01), saved on change; while « Lancer les sessions en CLI » is off, « File en attente : active le mode CLI dans Réglages ».
- **FR-14** — « Ajouter une tâche » opens a form in the Atelier, « Titre » optional and « Demande » required; « Ajouter » hands it to the project's dev agent (`dev-agent` BR-10), which starts it through the file, with the toast « Tâche confiée à l'agent dev : il la lance dans la file »; « Ajouter une tâche » is disabled while the project has no dev agent, « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier des tâches » under the file's head.
- **FR-15** — A task « En file » offers « Monter » and « Descendre », one place in the order; a started one « Voir la session », which opens its session in Sessions live; one « À voir » « Remettre en file », at the end, its next start a new session; every one « Retirer de la file », asking « Retirer cette tâche ? » and saying for a started one that its session and worktree stay and its place frees; « Retirer les mergées » removes every « Mergée » one.

## Pull requests

- **FR-02** — « PR » lists the project's landing entries (`project` BR-07) newest first, each with its status dot, subject, worktree, age and tag « Prêt », « Merging… », « Échec » or « Orphelin », read again every 5 s; files that cannot be read are named above the list in « {n} entrée(s) illisible(s) ignorée(s) : {fichiers} », none says « Aucune pull request », and a failed refresh keeps the list as last read under a message saying so.
- **FR-03** — A click on an entry opens its detail beside the list (in its place below 1100 px, with « Tout l'atelier » to go back), the address keeping it: subject, branch, commit, the count and list of its files, its changelog entry, its body rendered as `sessions-live` FR-85 renders Claude's Markdown, and the reason of an « Échec »; an entry no longer in the list says so.
- **FR-04** — « Merger », shown for a « Prêt » entry that is not orphan and whose landing session was not launched (FR-11, `session` BR-49) while the mode is not « Auto », or whose last event sent to the dev agent asked the person first (`dev-agent` BR-07), sends the person's yes to the project's dev agent with the toast « Merge demandé à l'agent dev »; once sent for the entry's commit, the entry wears the tag « Demandé à l'agent dev » in the list and its detail while « Prêt » and « Merger » stays disabled, a second request doing nothing, until its commit changes or it goes; disabled with « Aucun agent dev pour ce projet » on hover while none is recorded, and saying under it that the agent is off, the yes kept for it, while it is switched off (`dev-agent` BR-06).
- **FR-11** — « Lancer le merge », shown for a « Prêt » entry that is not orphan whatever the mode and the dev agent, starts at once through Selo Ops' launch (`session` BR-24) the landing session of its worktree (`session` BR-47), in the project's checkout, in auto mode, its request the landing a dev agent's landing child gets (`dev-agent` BR-03), with the toast « Merge lancé »; disabled with « Merge déjà lancé pour ce commit » on hover once a landing session was launched for the entry's commit, with « Un merge est déjà en cours pour ce projet » while another landing session of the project runs (`session` BR-49), and while it starts; a refused or failed start says why in the toast « Merge non lancé : {raison} », so that a project with no dev agent lands from its Atelier too.
- **FR-05** — « Voir la session » opens in Sessions live the session that produced the entry's commit (`session` BR-47's rule), disabled with « Session introuvable dans l'export » on hover while none is found.
- **FR-06** — « Ouvrir le worktree » opens the entry's worktree folder in the file explorer of the machine Selo Ops runs on, as `bugs` FR-08 does, only a folder git records as a worktree of the project (`project` BR-07), never a file; a path git does not record, a folder gone or an explorer that cannot start said in the toast « Dossier non ouvert : {raison} ».
- **FR-07** — « Retirer de la liste » asks in the Atelier « Retirer cette entrée ? », saying that only the entry goes, the worktree and its branch staying; confirmed, the entry's file is deleted, the detail closes and « Entrée retirée » shows; a failed removal keeps the entry and the question with its error.

## Idées

- **FR-08** — « Idées » lists the project's ideas (`project` BR-08) in the file's order, each with its title (its text cut when it has none), scope and date; none says « Aucune idée notée ».
- **FR-09** — A click on an idea opens its detail (title, scope, date, text) with « Lancer », which opens the « Nouvelle session » window (`sessions-live` FR-44) on this project with the idea's title and text as its request, not sent, every choice open to change.
- **FR-16** — An idea's detail (FR-09) also offers « Mettre en file », which hands the idea's title and text, as « Lancer » fills them, to the project's dev agent (`dev-agent` BR-10), with the toast « Idée confiée à l'agent dev : il la lance dans la file »; disabled as « Ajouter une tâche » is (FR-14), its reason on hover.

## Journal

- **FR-12** — « Journal », a column on the right of the Atelier beside the segments, shows the project's changelog as the Projects page's « Journal des changements » does (`projects` FR-18), read again every 5 s while unfolded, its « Blueprint » link opening that blueprint in the Projects page's side panel (`projects` FR-10), the Atelier closed, so that the person reads what landed where they land it. « Replier le journal » folds it into a narrow strip on the right, the segments taking the width, and « Déplier le journal » opens it again; unfolded on first opening, the choice kept on this device. Below 1100 px it sits under the segments, the button of its title bar folding and unfolding it the same way.

## Whole Atelier

- **FR-10** — Every text the Atelier shows is in French: a refused or failed read, land, removal or change of the file is worded by the Atelier from the problem's code, any other failure reading « erreur inconnue ».

## Non-goals

- Writing a landing entry or an idea: selo writes the entries and the person the ideas; the Atelier removes an entry only (`project` BR-07, BR-08).

Retired:
