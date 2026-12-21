# LifeOS

What holds for LifeOS, the person's personal space beside Selo Code, on every page under `/life`: its Areas, projects, to-dos, reminders, notes and favourites. Pages cite these `BR` and `FR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Area` | `Area` | A lasting domain of the person's life, with an identity colour |
| `projet` | `LifeProject` | A LifeOS project, filed under one Area (not a code project) |
| `to-do` | `LifeTodo` | A thing to do, with an optional due date, reminder and repetition |
| `rappel` | `reminder` | A to-do's notification at its due date and reminder time |
| `note` | `Note` | A markdown file of the vault |
| `coffre` | `vault` | The person's notes folder, a git checkout of their private GitHub repository |
| `favori` | `Favourite` | A labelled web address |
| `Bloc-notes` | `scratchpad` | A LifeOS project's free text, kept by Selo Ops |
| `Citée par` | `backlinks` | The notes citing a note through `[[…]]` |

## Business rules

- **BR-01** — An Area is a lasting domain of the person's life (a name, unique, and one of four identity colours); a LifeOS project belongs to one Area (a name, unique in its Area, a one-line description, an optional due date); an Area is deleted only once it holds no project, and deleting an Area or a project deletes its to-dos and favourites and moves its notes to the vault's `LifeOS` folder, never deleting a note.
- **BR-02** — A to-do has a title (required), an optional filing (an Area or a project), an optional due date, an optional reminder time and a repetition (« Aucune », « Chaque jour », « Chaque semaine », « Chaque mois »); a reminder or a repetition set with no due date takes today; it is late when its due date is before today, due today when it is today, by the machine's date; checking a repeated to-do moves its due date to its first occurrence after today and after its current due date (a monthly one on the 31st falls on the month's last day) and keeps it open; a checked one keeps its day until « Vider les faites » deletes it.
- **BR-03** — At its due date and reminder time, an open to-do raises once per occurrence, on every registered device (`app` FR-16) and in the desktop app's window as a Windows notification (`desktop` FR-06), « Rappel · {Area or project} » with its title, recorded in the notification centre (`app` FR-35), whatever « Par projet » checks (`app` FR-36); a window of the app in front shows instead a toast « Rappel · {titre} » with « Ouvrir »; a click opens it in « To-do » (`life-todo` FR-02); one whose moment passed while Selo Ops was stopped raises once at its next start; a changed date or time sets it again.
- **BR-04** — The vault is the folder of « Coffre » (`settings` BR-37); LifeOS's notes live in its `LifeOS` folder: a note is the markdown file `{title}.md` in its filing's folder under it (`Areas/{Area}/` for an Area, `Areas/{Area}/{Projet}/` for a project, `LifeOS` itself for none), so that the vault reads in Obsidian; renaming an Area or a project moves its folder; a note's title is unique among LifeOS's notes, case ignored, and a title a Windows file name cannot hold is refused.
- **BR-05** — Selo Ops reads the vault's notes on each read, so that a note written in Obsidian or by hand shows; it writes only notes, never a token, a setting or a key; a save of a note whose file changed since it was opened is refused (« Cette note a changé ailleurs, recharge-la. »), so that an edit made meanwhile is never lost.
- **BR-06** — Selo Ops commits each change of a note it writes, and every 10 minutes commits the notes changed outside it, takes GitHub's changes and pushes to `origin` with the machine's git credentials; it stages only markdown files outside `Artefacts`, which selo alone commits (`project` BR-37), so that a file dropped in the vault is never pushed unseen and a selo work is never committed halfway; it never forces a push, and a conflict with GitHub stops the sync, shown (`app` FR-39), until it is resolved in the folder; only the app commits and pushes the vault, never an agent.
- **BR-07** — `[[Titre]]` (or `[[Titre|texte]]`) in a note cites the note of that title, case ignored; « Citée par » lists the notes citing it; renaming a note rewrites every `[[ancien titre]]` of the vault in the same commit.
- **BR-08** — A favourite is a label and an `http` or `https` address, global or filed under an Area or a project, opened in a new tab.
- **BR-09** — Each LifeOS project has one « Bloc-notes », free text of at most 20 000 characters, empty when the project is created; Selo Ops keeps it in its own database, never as a note of the vault (it is neither committed nor pushed, BR-06), an edit of the project leaves it as it is, and it goes with its project (BR-01).
- **BR-10** — The vault set before « Coffre » existed, with no `LifeOS` folder, gets one the first time Selo Ops reads it: every markdown file outside `Artefacts` and dot folders moves into it, its path below it unchanged, in one commit of the vault (BR-06), so that its notes keep their filings and their links; a move another program refuses puts every note back, and the next read moves them all. A folder newly saved in « Coffre » is never rearranged: its `LifeOS` and `Artefacts` folders are made, its markdown stays where it is, so that a wrong folder never has its files moved and pushed.

## Functional requirements

- **FR-01** — A to-do row reads its checkbox, its title (a click opens its window, FR-02), « 🔁 {répétition} », its filing as a tag in its Area's colour linking to its page (left out on that page), « 🔔 {heure} » and its due day (« aujourd'hui », « demain », « {jour} {date} »), late in `--danger`, today in `--warn`; a checked one is struck through.
- **FR-02** — The to-do window (« Nouvelle to-do », « To-do » to edit) holds « Titre », « Rangement » (« Sans rangement », the Areas, « {Area} › {Projet} »), « Échéance », « Rappel », « Répétition », then « Annuler » and « Enregistrer », and « Supprimer » when editing; a quick field « + Ajouter une to-do, puis Entrée » adds one with its page's filing and day, and « Nouvelle to-do » beside it opens the window with them.
- **FR-03** — The note window « Nouvelle note » holds « Titre » and « Rangement », a taken or invalid title said under it (BR-04); « Créer » opens the new note in edit mode (`life-note` FR-02).
- **FR-04** — The Area window (« Nouvelle Area », « Modifier l'Area ») holds « Nom » and « Couleur »; the project window (« Nouveau projet », « Modifier le projet ») « Nom », « En une phrase », « Area » and « Échéance »; each edit offers « Supprimer », which asks a confirmation naming what goes with it (BR-01).
- **FR-05** — A favourites strip shows each favourite as a chip opening its address, a pen opening its window to edit it (« Modifier le lien », with « Supprimer »), « × » removing it, and « + Lien », which opens the favourite window (« Libellé », « Adresse », an address that is not `http` or `https` refused under it).
