# Project

What holds for a project on every page: its terms and its rules, as Selo Ops reads them from the selo ops export and the project's `.planning` files. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `projet` | `ProjectOverview` | A repository of the export, its worktrees merged in, with its specs and blueprints. |
| `blueprint` | `Blueprint` | A piece of work in flight, or done, written under `.planning/blueprints/`. |
| `état` | `state` | Where a blueprint stands: « Brouillon », « Prêt », « En construction », « À revoir », « À fusionner », « Terminé », « Legacy ». |
| `avancement` | `stages`, `isReviewDone`, `isSpecMerged` | A blueprint's stages, review and spec merged, each done or not. |
| `fiche` | `SpecSheet` | A page spec or a domain sheet of the project. |
| `worktree` | `worktrees` | Another checkout of the project's repository, on its own branch. |
| `pull request` (`PR`) | `landing` entry | A worktree's work squashed into one commit and registered, waiting to be merged on the base branch. |
| `merge` | `land` | Bringing a pull request's commit onto the base branch. |
| `slot` | `slots` | A numbered place where the app of one checkout runs, on ports of its own (base ports + 10 per slot). |

## Business rules

- **BR-01** — A project is a repository the export holds a project file of (`session` BR-05); its specs, ideas, technical debt and changelog are read from its base checkout (the folder whose repository is its own), and a blueprint or a mockup to build that only a worktree holds is added with that worktree's branch, so that work in flight in a worktree shows, the base checkout's file winning when both hold it; a folder inside a checkout, on that checkout's branch, that the export holds a file of is a project of its own.
- **BR-02** — A blueprint's state is the export's, shown as « Brouillon » (written, not committed), « Prêt », « En construction », « À revoir », « À fusionner », « Terminé » and « Legacy », in that order; a blueprint is open unless « Terminé » or « Legacy ».
- **BR-03** — A blueprint's progress is its stages, each ticked or not and named by its component, then its review, then its spec merged, as the export gives them; a legacy blueprint has no progress.
- **BR-04** — A folder whose export holds no selo planning on its base checkout (no spec nor blueprint read, and no manifest read without error; a worktree's planning alone does not count) is no project: it is listed nowhere, so that a folder a session happens to open stays off the board, its sessions shown on Sessions live alone (`session` BR-05); an export error with its planning read leaves the project listed and open, the error shown.
- **BR-05** — A project's slots are the run files the selo plugin writes in its repository's git folder (`selo/slots/{n}.json`), read, never written, those of its own checkouts only, each with its checkout's branch, its components' names, modes and URLs; a run is « En cours » while it is not stopped, was recorded since the machine last booted and its supervisor or one of its components is still alive, else « Arrêté », so that a run left by a crash or a reboot never shows as running.
- **BR-06** — A page spec is a stub (« À bootstrapper ») when its file holds the line `Status: to bootstrap`: its page's code exists, its spec is not written yet.
- **BR-07** — A project's landing entries are the files the selo plugin writes in its repository's git folder (`selo/landings/{worktree}.json`), one per worktree whose work is squashed and waits to land on the base branch: its worktree, folder, branch, base branch, commit, subject, body, files, changelog entry, blueprint, when it became ready, and its status « Prêt » (`ready`), « Merging… » (`landing`) or « Échec » (`failed`, with its reason); Selo Ops reads them and never writes one, only removes one on the person's request (`workbench` FR-07); a file that cannot be read is skipped and named; an entry at whose folder git records no worktree (the repository's own record of its worktrees, whatever the export lists) is « Orphelin », shown and removable, never landed.
- **BR-08** — A project's ideas are its `.planning/ideas.md`, read, and written only to append an idea from the multi-action input (BR-09) and to remove an idea converted into a to-do item (`todo` BR-05): one scope per `## {scope}` section, one idea per `- {date} — **{title}:** {text}` line, read too with `-` in place of `—` and with no bold (the title then the words before the first `:`, else none).
- **BR-09** — The multi-action input (`sessions-live` FR-115, `workbench` FR-24) offers four actions above its text (2000 characters at most, its count shown), « Dev maintenant » chosen first, then « Idée », « Bug » and « À faire »: « Dev maintenant » sends the text as a reply to the session its page names (`session` BR-28); « Idée » appends it to the project's ideas (BR-08) under the scope « app », dated the day, its title the text cut at a word before 80 characters; « Bug » hands the project's dev agent a work fixing the bug the text describes (`dev-agent` BR-10), disabled while the project has no dev agent with « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier un bug » on hover; « À faire » adds a to-do item (`todo` BR-01, BR-02), its title the text cut so, its whole text as description when cut; once a non-Dev action succeeded, a toast says where the text went (« Idée notée dans .planning/ideas.md », « Bug confié à l'agent dev : il lance la correction », « À-faire ajouté à la liste du projet »), the text clears and the choice goes back to « Dev maintenant »; a refused or failed action keeps the text and the choice, its reason above « Envoyer ».
- **BR-10** — A project file of the export whose folder (a checkout or a worktree) no longer exists holds no project nor checkout of the projects pages, so that a removed worktree leaves them; its sessions keep the project and branch it names; a folder that cannot be checked for another reason (permission, network) counts as present. At Selo Ops' start, such a file that no hook wrote for more than 7 days is deleted from the export; a recent one stays, ignored, until its folder comes back or it ages.

Retired:
