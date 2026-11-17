# Bugs

Route: `/bugs` · Domain: `bug-monitor`, `settings`, `app`

The bugs Selo Ops' bug monitor noted across every project, so that the person reads each one and sends its fix to the monitor.

## List

- **FR-01** — The page lists the bug list's entries (`bug-monitor` BR-06) newest first, each with its title, its status (« ouvert », « lancé », « corrigé », « écarté », each in its own colour), its project (« Aucun projet » when none) and its age, read again every 5 s; an entry that cannot be read is left out, an empty or missing list says « Aucun bug noté par le moniteur », and a failed refresh after a first load keeps the list as last read under a message saying so.

## Detail

- **FR-02** — A click on a bug opens its detail beside the list (in its place below 1100 px, with « Tous les bugs » to go back), the address keeping it: title, status, project and folder, its dates, the session it was found in as a link that opens that session in Sessions live, then its description, evidence and fix prompt formatted as `sessions-live` FR-85 renders Claude's Markdown; a bug no longer in the list says so.
- **FR-03** — The detail of an « ouvert » bug offers « Envoyer au moniteur » (`bug-monitor` BR-07), disabled with its reason while the bug has no project, or « Moniteur de bugs » or « Lancer les sessions en CLI » is off (`settings` BR-05); a sent bug turns « lancé » with « Envoyé au moniteur : la session de correction apparaîtra sous lui dans Sessions live », and a refused or failed send keeps it « ouvert » and says why under the button.

## Non-goals

- Setting a bug « corrigé » or « écarté », editing or deleting it, or sending a « lancé » bug again: the page reads the list and sends fixes only.
