# Bugs

Route: `/bugs` · Domain: `bug-monitor`, `settings`, `app`

The bugs of Selo Ops and selo that Selo Ops' bug monitor noted, so that the person reads each one, sets its status and launches or sends its fix.

## List

- **FR-01** — The page lists the bug list's entries (`bug-monitor` BR-06) newest first, each with its title, its status (« ouvert », « lancé », « corrigé », « écarté », each in its own colour), its project (« Aucun projet » when none) and its age, read again every 5 s; an entry that cannot be read is left out and named above the list in « {n} fichier(s) de bug illisible(s) ignoré(s) : {fichiers} » (`bug-monitor` BR-09), an empty or missing list says « Aucun bug noté par le moniteur », a folder that cannot be read says « Liste des bugs illisible : le dossier {dossier} est inaccessible. » with « Réessayer », and a failed refresh after a first load keeps the list as last read under a message saying so.
- **FR-04** — Above the list, « Rechercher un bug… » filters on the id, title, description and evidence, and the status filters « Ouverts » (chosen on opening), « Lancés », « Corrigés », « Écartés » and « Tous » each carry their count, on one line that scrolls below 1100 px; with none for the search, « Aucun bug ne correspond à « {recherche} ». » and « Tout afficher », with none for a status filter alone, « Aucun bug pour ce filtre. ».

## Detail

- **FR-02** — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: title, status, project and folder, its dates, the session it was found in as a link that opens that session in Sessions live, its id beside it with a copy button and the toast of a copy, so that the monitor or a fix can be pointed at that session's data, then its description, evidence and fix prompt formatted as `sessions-live` FR-85 renders Claude's Markdown; a bug no longer in the list says so.
- **FR-03** — The detail of an « ouvert » bug offers « Envoyer au moniteur » (`bug-monitor` BR-07), disabled with its reason while « Moniteur de bugs » or « Lancer les sessions en CLI » is off (`settings` BR-05); a sent bug turns « lancé » with « Envoyé au moniteur : la session de correction apparaîtra sous lui dans Sessions live », and a refused or failed send keeps it « ouvert » and says why under the button.
- **FR-05** — The detail of an « ouvert » bug also offers « Lancer la correction », which opens the « Nouvelle session » window (`sessions-live` FR-44) in Selo Ops' own project, on « Avancé », « Confier à l'agent » with « Nouveau worktree » on (selo picks the lane), its request filled with the bug's fix prompt; once that session starts (`sessions-live` FR-62) the bug turns « lancé » and keeps it (`bug-monitor` BR-09), its detail then reading « Correction lancée il y a {durée} dans {session} » with « Ouvrir », which opens that session in Sessions live; disabled with `sessions-live` FR-60's reasons, or « Projet Selo Ops introuvable dans l'export » on hover while the export holds no project for Selo Ops' checkout.
- **FR-06** — « Statut : {statut} » opens a menu « ouvert », « lancé », « corrigé », « écarté », the current one dimmed, and the one chosen becomes the bug's status (`bug-monitor` BR-09), reopening included; a failed write keeps the status with its error.
- **FR-07** — Every text the page shows around the bugs is in French: a refused or failed read, send or status change is worded by the page from the problem's code, any other failure reading « erreur inconnue », never the API's own message.

## Non-goals

- Editing or deleting a bug, or filtering by project: the page sets a bug's status and launches or sends its fix only.
- Translating a bug the monitor already wrote: the page shows its title, description, evidence and fix prompt as written (`bug-monitor` BR-06).
