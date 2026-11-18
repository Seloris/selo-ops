# Pull request rename

Pages: `workbench`, `projects`, `sessions-live` · Domain: `session`, `project`, `dev-agent` · Components: `api`, `web`

## Spec delta
- workbench ~ FR-01 — « … then two segments « À lander · {n} » and « Idées · {n} », the one chosen kept in the address, « À lander » on opening (an address naming another segment opens « À lander »), … » → « … then two segments « PR · {n} » and « Idées · {n} », the one chosen kept in the address, « PR » on opening (an address naming another segment opens « PR »), … »
- workbench ~ FR-02 — « « À lander » lists … tag « Prêt », « Landing… », « Échec » or « Orphelin », … none says « Rien à lander », … » → « « PR » lists … tag « Prêt », « Merging… », « Échec » or « Orphelin », … none says « Aucune pull request », … »
- workbench ~ FR-04 — « « Lander », shown … with the toast « Landing demandé à l'agent dev »; … while « Prêt » and « Lander » stays disabled, … » → « « Merger », shown … with the toast « Merge demandé à l'agent dev »; … while « Prêt » and « Merger » stays disabled, … »
- workbench ~ FR-11 — « « Lancer le landing », shown … with the toast « Landing lancé »; disabled with « Landing déjà lancé pour ce commit » on hover … in the toast « Landing non lancé : {raison} », … » → « « Lancer le merge », shown … with the toast « Merge lancé »; disabled with « Merge déjà lancé pour ce commit » on hover … in the toast « Merge non lancé : {raison} », … »
- projects ~ FR-06 — « … technical debts and « à lander », the project's landing entries (`project` BR-07); the ideas tile and the « à lander » tile … » → « … technical debts and « PR », the project's pull requests (`project` BR-07); the ideas tile and the « PR » tile … »
- sessions-live ~ FR-105 — « … reads « Lande le travail de {session} » … reads « Landing en cours » … then « Landé par {session} », or « Landing en échec » … reads « Prêt à lander », « Échec » « Landing en échec », … » → « … reads « Merge le travail de {session} » … reads « Merging en cours » … then « Mergé par {session} », or « Merge en échec » … reads « Prêt à merger », « Échec » « Merge en échec », … »
- sessions-live ~ FR-29 — « … a landing session's « landing » (`session` BR-22) cyan, … » → « … a landing session's « merge » (`session` BR-22) cyan, … »
- session ~ BR-22 — « … a landing session (BR-47) reads « landing » in place of its flow, … » → « … a landing session (BR-47) reads « merge » in place of its flow, … »
- session ~ BR-49 — « … (the Atelier's « Lancer le landing », `workbench` FR-11, … » → « … (the Atelier's « Lancer le merge », `workbench` FR-11, … »
- session ~ BR-40 — « … archived once that entry goes or turns « Landing… » while … » → « … archived once that entry goes or turns « Merging… » while … »
- project ~ BR-07 — « … its status « Prêt » (`ready`), « Landing… » (`landing`) or « Échec » … » → « … its status « Prêt » (`ready`), « Merging… » (`landing`) or « Échec » … »
- dev-agent ~ BR-03 — « … or the event of the Atelier's « Lander », whichever comes first, … » → « … or the event of the Atelier's « Merger », whichever comes first, … »
- dev-agent ~ BR-07 — « … the Atelier's « Lander » (`workbench` FR-04) sends that yes … » → « … the Atelier's « Merger » (`workbench` FR-04) sends that yes … »

## Business decisions
- How far does the rename go? → What the person reads: every French string of the app (Atelier, Projects, Sessions live, Réglages, Aide, toasts, errors), « atterrissage » and « atterrir » included, and the specs' quoted strings; the English spec prose, code identifiers, API routes and contract, database, the selo plugin's landing entries and `landing.mjs`, the prompts Selo Ops sends to sessions, `CLAUDE.md`, the rules, past blueprints and changelog entries keep « landing » (the plugin's skills read and write "land": renaming its contract or the prompts would make a session misread its job; history is frozen).
- Which words? → the list « PR » (label and segment « PR · {n} », heading « Pull requests », empty « Aucune pull request »), in progress « Merging… » / « Merging en cours », the action « Merger », « Lancer le merge », « Merge lancé / demandé / déjà lancé / non lancé », « Prêt à merger », « Mergé par », « Merge le travail de », « Merge en échec », the session type « merge », the help legend « Merge », « l'atterrissage » → « le merge », « prêt à atterrir » → « prêt à merger » (the person's words: merging for the ongoing step, PR / Pull Request for the list).

### Decided during build
- Specs quoting a renamed label outside the delta (`session` BR-40, `project` BR-07, `dev-agent` BR-03 and BR-07) → their `~` lines added to the delta (the merged specs must not quote a label the app no longer shows).
- Labels the list did not name → « Entrées à lander » (the list's accessible name) « Pull requests », « Landing non demandé » « Merge non demandé », « le mode Auto lande sans ton oui » « le mode Auto merge sans ton oui », « un landing est déjà lancé » « un merge est déjà lancé », « {n} entrée(s) prête(s) à lander » « … prête(s) à merger » (the same words, merge for the step, pull request for the list).
- The demo seed's session recap « … prêt à lander. » → « … prêt à merger. » (demo data the person reads; stage 1 is not comments only).
- The dev agent's prompts quoting the Atelier's « Lander » (its events, its landing rule) → kept (the prompts keep « landing » by the first decision; the event they name is unchanged).

## Technical defaults
- The business term → a glossary row in the `project` sheet: « pull request » (`PR`) = identifier `landing` entry, « merge » = `land`, added by hand at the merge (a delta line has no form for a glossary row).
- The zone heading `## À lander` of `workbench` → `## Pull requests`, renamed at the merge (a heading carries no id).
- i18n keys, CSS tokens, test helpers → kept (`landing`), only their French values change (the identifier stays the plugin's term).
- Code comments quoting a renamed French string → rewritten with it (a stale quote misleads the next reader); api has comments only, no user-facing text.

### Decided during build
- Comments quoting the status value `landing` (« landing » for the enum, not a label) → kept (an identifier).

## Stages
1. api — `refactor(pull-request-rename): api — comments quote the PR and merge labels`
2. web — `feat(pull-request-rename): web — « landing » reads PR and merge`

## Tests
- api: none (comments only, no behaviour).
- web: the unit tests asserting a renamed label follow it (workbench view, session view, session text, trail: « merge » in cyan, « Merger », « Mergé »).
- browser: the Atelier's « PR · {n} » segment, an entry's « Merging… » tag, « Merger » and « Lancer le merge » at 1280 and under 1100 px; a session detail's merge line; the Projects « PR » tile; the help lifecycle legend « Merge ».

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test (« Merging… » absent from the demo data: checked by its fr.json value only; under 1100 px not reached, the window resize kept the wide layout)
- [x] Spec merged
