# Livraisons

Route: `/deliveries` · Domain: `project`, `ticket`, `app`

What was delivered each day across the export's projects, so that the person reads in one place what landed, where and from which work. Read-only.

## Header

- **FR-01** — The page reads « Livraisons » with « Ce qui a été livré chaque jour, par projet »; it lists every changelog entry of the export's projects whose landing commit is found, as the Journal finds it (`projects` FR-18, `project` BR-13, BR-14), read again once a minute; a project with no changelog lists nothing and says nothing.

## Days

- **FR-02** — The days run newest first, a day being the local day of its entries' landing commits, only the days holding an entry shown, each with its date in French, « aujourd'hui » or « hier » when it is one, and its count of entries; the last 30 days (today and the 29 before) show first, and « Voir plus », shown while an entry landed before them, adds 30 more days each time; none in the window says « Aucune livraison sur les {n} derniers jours. ».
- **FR-03** — Each day groups its projects in the order the person set in Sessions live (`sessions-live` FR-05), the projects not placed after them by name; each project shows its name, then the versions its entries of that day landed in (« v0.119 »), newest first, each once.
- **FR-04** — Each entry of a project shows, newest first, its kind as the changelog writes it (« Ajouté », `Fixed`, `project` BR-12) in the colour of its kind as the Journal's tag (« Note » for an entry with none), its text, then its landing commit's short hash, which opens that PR's detail in the project's Dashboard Projet (`workbench` FR-27), the number of its ticket (« #12 »: the ticket that recorded this landing commit, `ticket` BR-07, else the one linked to the session that developed it, BR-11), which opens that ticket on the project's board (`workbench` FR-48), its title on hover, and « Session », which opens in Sessions live the session the Journal names as having developed it; a ticket not found, or no session named, shows no link.

## Errors

- **FR-05** — A project whose git history cannot be read shows one error line above the days, « {projet} : historique git illisible, ses livraisons ne sont pas listées. », git's reason on hover, the other projects still listed; a failed read of the whole page says so in place of the days.

## Non-goals

- No filter, search nor edit: the Journal of each project (`projects` FR-18) and its Dashboard Projet hold the rest.
- The JOB DONE footers of the sessions are not read: the changelog's landing commits are what landed.

Retired:
