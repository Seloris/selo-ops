# Bugs

Route: `/bugs` · Domain: `bug-monitor`, `settings`, `app`

The bugs of Selo Ops and selo that Selo Ops' bug monitor noted, so that the person reads each one, sets its status and launches its fix.

## List

- **FR-01** — The page lists the bug list's entries (`bug-monitor` BR-06) newest first, each with its title, its status (« ouvert », « lancé », « corrigé », « écarté », each in its own colour), its project (« Aucun projet » when none) and its age, read again every 5 s; an entry that cannot be read is left out and named above the list in « {n} fichier(s) de bug illisible(s) ignoré(s) : {fichiers} » (`bug-monitor` BR-09), an empty or missing list says « Aucun bug noté par le moniteur », a folder that cannot be read says « Liste des bugs illisible : le dossier {dossier} est inaccessible. » with « Réessayer », and a failed refresh after a first load keeps the list as last read under a message saying so.
- **FR-04** — Above the list, « Rechercher un bug… » filters on the id, title, description and evidence, and the status filters « Ouverts » (chosen on opening), « Lancés », « Corrigés », « Écartés » and « Tous » each carry their count, on one line that scrolls below 1100 px; with none for the search, « Aucun bug ne correspond à « {recherche} ». » and « Tout afficher », with none for a status filter alone, « Aucun bug pour ce filtre. ».
- **FR-08** — Beside the page's title, « Ouvrir le dossier » opens the bug list's folder (`bug-monitor` BR-06) in the file explorer of the machine Selo Ops runs on, whatever device shows the page; a folder not created yet or an explorer that cannot start is said in a toast, « Dossier non ouvert : {raison} », and opens nothing.

## Detail

- **FR-02** — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: title, status, project and folder, its dates, the session it was found in as a link that opens that session in Sessions live, its id beside it with a copy button and the toast of a copy, so that the monitor or a fix can be pointed at that session's data, then its description, evidence and fix prompt formatted as `sessions-live` FR-85 renders Claude's Markdown; a bug no longer in the list says so.
- **FR-05** — The detail of an « ouvert » bug offers one fix button, « Lancer la correction », which opens the « Nouvelle session » window (`sessions-live` FR-44) in Selo Ops' own project, on « Avancé », « Confier à l'agent » with « Nouveau worktree » on (selo picks the lane), its request filled with the bug's fix prompt, then the instruction to read the session it was found in through Selo Ops and to reproduce the bug first, « Agent » and « Dans » locked on the bug monitor and Selo Ops' project (`sessions-live` FR-108), every other choice open to change, the session named after the bug's title; once that session starts (`sessions-live` FR-62) it shows under the bug monitor (`bug-monitor` BR-07) and the bug turns « lancé » and keeps it (`bug-monitor` BR-09), its detail then reading « Correction lancée il y a {durée} dans {session} » with « Ouvrir », which opens that session in Sessions live; disabled with `sessions-live` FR-60's reasons, or « Projet Selo Ops introuvable dans l'export » on hover while the export holds no project for Selo Ops' checkout.
- **FR-10** — An « ouvert » bug's detail also offers « Mettre en file », which adds at the end of Selo Ops' own project's task queue (`task-queue` BR-01) a task named after the bug's title, its request the one « Lancer la correction » fills (FR-05), its origin the bug, with the toast « Bug mis en file »; once it starts the bug turns « lancé » (`bug-monitor` BR-09); disabled with « Déjà dans la file » on hover while a task made from it is « En file », « En cours » or « À merger », else as « Lancer la correction » is.
- **FR-06** — « Statut : {statut} » opens a menu « ouvert », « lancé », « corrigé », « écarté », the current one dimmed, and the one chosen becomes the bug's status (`bug-monitor` BR-09), reopening included; a failed write keeps the status with its error.
- **FR-09** — « Supprimer », whatever the bug's status, asks « Supprimer ce bug ? », saying the bug and its file go for good and that the monitor may note it again if it meets it again; confirmed, the bug's entry and the fix session Selo Ops kept for it are deleted (`bug-monitor` BR-09), the detail closes and « Bug supprimé » shows; a failed deletion keeps the bug and the question open with its error.
- **FR-07** — Every text the page shows around the bugs is in French: a refused or failed read or status change is worded by the page from the problem's code, any other failure reading « erreur inconnue », never the API's own message.

## Non-goals

- Editing a bug, or filtering by project: the page sets a bug's status, launches its fix and deletes it only.
- Translating a bug the monitor already wrote: the page shows its title, description, evidence and fix prompt as written (`bug-monitor` BR-06).

Retired: FR-03
