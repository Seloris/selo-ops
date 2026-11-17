# Bugs in French

An iteration on the bug monitor and the « Bugs » page (`bug-monitor` BR-05, `bugs` FR-01..06), on the branch of bug-monitor-count.

Pages: `bugs` · Domain: `bug-monitor` · Components: `api`, `web`

## Spec delta
- bug-monitor ~ BR-05 — « adds one entry to the bug list (BR-06), its title, description and evidence in French, per bug » → « adds one entry to the bug list (BR-06), its title, description, evidence and fix prompt in French whatever the language of the session read, code, paths, commands and ids kept as they are, the fix prompt saying what goes wrong, where, and what the fix must achieve, per bug »
- bugs + FR-07 — Every text the page shows around the bugs is in French: a refused or failed read, send or status change is worded by the page from the problem's code, any other failure reading « erreur inconnue », never the API's own message.
- bugs + Non-goal: « Translating a bug the monitor already wrote: the page shows its title, description, evidence and fix prompt as written (`bug-monitor` BR-06). »

## Business decisions
- Which texts of a bug in French → all four the monitor writes, the fix prompt included and explained (what goes wrong, where, the expected result), the session's language aside (request).
- Bugs already written in English → kept as written: the monitor never rewrites an entry (BR-06) and the page does not translate; the person dismisses or sends them as they are (smallest change, no rewrite path).
- A failure the page has no words for → « erreur inconnue », not the API's English detail (request: all the display in French).

### Decided during build
- The « Nouvelle session » window that « Lancer la correction » opens → keeps its own failure wording (`sessions-live`), outside FR-07 (the blueprint names the read, the send and the status change; the window is shared with Sessions live).

## Technical defaults
- Monitor prompt → the French rule moved into its own sentence, stated for the four fields, with « even when the session and its conversation are in English » and the identifiers kept; the prompt's other instructions stay in English (repository language, read by an agent).
- Api errors → their `code` stays the contract and their `detail` stays English (api `CLAUDE.md`: stable codes, the front words them); no api change but the prompt.
- Web → one wording by problem code for the read, the send and the status change (`not_found`, `bug_not_open`, `bug_monitor_off`, `cli_launch_off`, `bugs_unreadable`, a `400` read as « statut invalide »), the API's detail kept for the console only.
- Demo → the seeded bugs' description, evidence and fix prompt translated to French.

### Decided during build
- Demo fix prompts → rewritten in French in the new shape (what goes wrong, where, the expected result), not word for word (the seed shows what the monitor now writes).
- Web wording → a send refused with any other code (its `400` included) reads « Envoi impossible : erreur inconnue », « statut invalide » being the status change's alone; an unreadable folder reads « dossier inaccessible » after a failed send, status change or refresh (the code alone, the folder named in the first read's message only).
- The API's detail → kept on the thrown error (one `BugsFailure` for the read, the send and the status change), never shown nor logged: the web logs nothing to the console elsewhere (smallest change).

## Stages
1. api — `feat(bug-french): api — the bug monitor writes its four texts in French`
2. web — `feat(bug-french): web — bug page failures worded in French`

## Tests
- api: the monitor's first prompt and an events prompt name the four fields in French and keep identifiers; demo seed untouched by tests.
- web: `bugView` — a status change refused (`not_found`, `400`) and an unknown failure word French texts, never the given message; a read failure with an unknown code reads « erreur inconnue ».
- browser: demo, « Bugs » at 1280 and 390 px: the seeded bugs read in French; a status change and a send answered by the API read in French.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: 1280 px passed on the demo, read from the page text (seeded bugs in French, « Ce bug n’est plus ouvert » for a send the API refused, a status change); 390 px not run (the browser window would not resize) and no screenshot (capture timed out)
- [x] Spec merged
