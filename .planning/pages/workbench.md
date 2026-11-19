# Dashboard Projet

Route: none, a window over the page it is opened from (`?atelier={project id}`) · Domain: `project`, `todo`, `dev-agent`, `settings`, `app`

A project's workbench: the worktrees whose work waits to land and the ideas noted, so that the person lands the one and starts a session on the other where they already are.

## Header

- **FR-01** — The Dashboard Projet is a project's window, opened over the page where the person is (Projects, Sessions live) without leaving it, so that the page stays as it was behind: on Projects, over the whole page, a click outside closing it; on Sessions live, in the zone of a session's detail, over the open session or in its place when none is open, the list compact on its left and usable (`sessions-live` FR-82; in the full screen of `sessions-live` FR-37, over the centre and the panel), so that the person keeps the sessions in sight (below 1024 px, over the whole page as on Projects); « Fermer » or Échap close it, and the address keeps it open (back closes it): its header names the project and its effective mode (« Mode : Manuel », `settings` BR-08), then three segments « PR · {n} », « À faire · {n} » (FR-19) and « Idées · {n} », and in Selo Ops' own project's Dashboard Projet only (the export's project for Selo Ops' checkout, as `bugs` FR-05 finds it) a fourth, « Bugs · {n} » (FR-17), the one chosen kept in the address, « PR » on opening (an address naming another segment, or « Bugs » in another project's Dashboard Projet, opens « PR »), the project's « Journal » beside them on the right (FR-12).

## Pull requests

- **FR-02** — « PR » lists the project's landing entries (`project` BR-07) newest first, each with its status dot, subject, worktree, age and tag « Prêt », « Merging… », « Échec » or « Orphelin », read again every 5 s; files that cannot be read are named above the list in « {n} entrée(s) illisible(s) ignorée(s) : {fichiers} », none says « Aucune pull request », and a failed refresh keeps the list as last read under a message saying so.
- **FR-03** — A click on an entry opens its detail beside the list (in its place below 1100 px, with « Tout le Dashboard Projet » to go back), the address keeping it: subject, branch, commit, the count and list of its files, its changelog entry, its body rendered as `sessions-live` FR-85 renders Claude's Markdown, and the reason of an « Échec »; an entry no longer in the list says so.
- **FR-04** — « Merger », shown for a « Prêt » entry that is not orphan and whose landing session was not launched (FR-11, `session` BR-49) while the mode is not « Auto », or whose last event sent to the dev agent asked the person first (`dev-agent` BR-07), sends the person's yes to the project's dev agent with the toast « Merge demandé à l'agent dev »; once sent for the entry's commit, the entry wears the tag « Demandé à l'agent dev » in the list and its detail while « Prêt » and « Merger » stays disabled, a second request doing nothing, until its commit changes or it goes; disabled with « Aucun agent dev pour ce projet » on hover while none is recorded, and saying under it that the agent is off, the yes kept for it, while it is switched off (`dev-agent` BR-06).
- **FR-11** — « Lancer le merge », shown for a « Prêt » entry that is not orphan whatever the mode and the dev agent, starts at once through Selo Ops' launch (`session` BR-24) the landing session of its worktree (`session` BR-47), in the project's checkout, in auto mode, its request the landing a dev agent's landing child gets (`dev-agent` BR-03), with the toast « Merge lancé »; disabled with « Merge déjà lancé pour ce commit » on hover once a landing session was launched for the entry's commit, with « Un merge est déjà en cours pour ce projet » while another landing session of the project runs (`session` BR-49), and while it starts; a refused or failed start says why in the toast « Merge non lancé : {raison} », so that a project with no dev agent lands from its Dashboard Projet too.
- **FR-05** — « Voir la session » opens in Sessions live the session that produced the entry's commit (`session` BR-47's rule), disabled with « Session introuvable dans l'export » on hover while none is found.
- **FR-06** — « Ouvrir le worktree » opens the entry's worktree folder in the file explorer of the machine Selo Ops runs on, as `bugs` FR-08 does, only a folder git records as a worktree of the project (`project` BR-07), never a file; a path git does not record, a folder gone or an explorer that cannot start said in the toast « Dossier non ouvert : {raison} ».
- **FR-07** — « Retirer de la liste » asks in the Dashboard Projet « Retirer cette entrée ? », saying that only the entry goes, the worktree and its branch staying; confirmed, the entry's file is deleted, the detail closes and « Entrée retirée » shows; a failed removal keeps the entry and the question with its error.

## À faire

- **FR-19** — « À faire » lists the project's to-do items (`todo` BR-01) in the file's order, each with its title, its size badge « {taille} · {durée} » (`todo` BR-02, BR-03; « Estimation… » while estimated, « Taille ? » when none), « Lancé le {date} » once launched (`todo` BR-04) and « Lancer un dev » (FR-22), read again every 5 s; none says « Rien à faire », and a failed read keeps the list as last read under a message saying so.
- **FR-20** — « Ajouter » opens a form in the segment, a title (required, 200 characters at most) and a description (optional, 4000 at most); « Enregistrer » adds the item at the end of the list, its size then estimated (`todo` BR-02), with the toast « À-faire ajouté »; « Annuler » closes the form, and a refused write keeps the form with its reason.
- **FR-21** — A click on an item opens its detail beside the list (in its place below 1100 px, with « Toute la liste » to go back), the address keeping it: title, description, size with its duration and « estimée » or « choisie » (`todo` BR-03), launch date; « Modifier » edits the title and the description in the same form as FR-20; « Taille » sets S, M, L or XL by hand (`todo` BR-03); « Supprimer » asks « Supprimer cet à-faire ? » and, confirmed, removes it with « À-faire supprimé »; an item no longer in the list says so.
- **FR-22** — « Lancer un dev », on an item's row and in its detail, hands the item to the project's dev agent (`todo` BR-04) with the toast « À-faire confié à l'agent dev : il le lance aussitôt », a refusal said in the toast « À-faire non confié : {raison} »; disabled while the project has no dev agent, « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier des à-faire » on hover, and once the item is launched, « Déjà confié à l'agent dev le {date} » on hover.

## Idées

- **FR-08** — « Idées » lists the project's ideas (`project` BR-08) in the file's order, each with its title (its text cut when it has none), scope and date; none says « Aucune idée notée ».
- **FR-09** — A click on an idea opens its detail (title, scope, date, text) with « Lancer », which opens the « Nouvelle session » window (`sessions-live` FR-44) on this project with the idea's title and text as its request, not sent, every choice open to change.
- **FR-16** — An idea's detail (FR-09) also offers « Confier au dev », which hands the idea's title and text, as « Lancer » fills them, to the project's dev agent (`dev-agent` BR-10), with the toast « Idée confiée à l'agent dev : il la lance aussitôt », a refusal said in the toast « Idée non confiée : {raison} »; disabled while the project has no dev agent, « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier des idées » on hover.
- **FR-23** — An idea's detail (FR-09) also offers « Convertir en à-faire » (`todo` BR-05): the idea leaves « Idées », the new item opens in « À faire » with the toast « Idée convertie en à-faire », and a refusal says why in the toast « Idée non convertie : {raison} ».

## Bugs

- **FR-17** — « Bugs » lists the bug list's « ouvert » bugs (`bug-monitor` BR-06), {n} counting them, newest first, each with its title, status and age, read again every 5 s; none says « Aucun bug ouvert », and a failed read keeps the list as last read under a message saying so, worded as `bugs` FR-07 words it.
- **FR-18** — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: its facts and texts as `bugs` FR-02 shows them, and « Lancer la correction » with its toasts, its disabled reasons and its « Correction lancée … Ouvrir » line, as `bugs` FR-05 does; the detail stays on its bug once it turns « lancé », and a bug no longer in the bug list says so; « Statut » and « Supprimer » stay on the Bugs page, reached by « Ouvrir dans Bugs ».

## Journal

- **FR-12** — « Journal », a column on the right of the Dashboard Projet beside the segments, shows the project's changelog as the Projects page's « Journal des changements » does (`projects` FR-18), read again every 5 s while unfolded, its « Blueprint » link opening that blueprint in the Projects page's side panel (`projects` FR-10), the Dashboard Projet closed, so that the person reads what landed where they land it. « Replier le journal » folds it into a narrow strip on the right, the segments taking the width, and « Déplier le journal » opens it again; unfolded on first opening, the choice kept on this device. Below 1100 px it sits under the segments, the button of its title bar folding and unfolding it the same way.

## Whole Dashboard Projet

- **FR-10** — Every text the Dashboard Projet shows is in French: a refused or failed read, land, removal, hand-off, to-do write or conversion is worded by the Dashboard Projet from the problem's code, any other failure reading « erreur inconnue ».

## Non-goals

- Writing a landing entry or an idea: selo writes the entries and the person the ideas; the Dashboard Projet removes an entry, and an idea only when it converts it into a to-do item (`project` BR-07, BR-08, `todo` BR-05).

Retired: FR-13, FR-14, FR-15
