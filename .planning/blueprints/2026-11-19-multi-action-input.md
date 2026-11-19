# Multi-action input

Pages: `sessions-live`, `workbench` · Domain: `project`, `session`, `dev-agent` · Components: `api`, `web`

## Spec delta
- project + BR-09 — The multi-action input (`sessions-live` FR-115, `workbench` FR-24) offers four actions above its text (2000 characters at most, its count shown), « Dev maintenant » chosen first, then « Idée », « Bug » and « À faire »: « Dev maintenant » sends the text as a reply to the session its page names (`session` BR-28); « Idée » appends it to the project's ideas (BR-08) under the scope « app », dated the day, its title the text cut at a word before 80 characters; « Bug » hands the project's dev agent a work fixing the bug the text describes (`dev-agent` BR-10), disabled while the project has no dev agent with « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier un bug » on hover; « À faire » adds a to-do item (`todo` BR-01, BR-02), its title the text cut so, its whole text as description when cut; once a non-Dev action succeeded, a toast says where the text went (« Idée notée dans .planning/ideas.md », « Bug confié à l'agent dev : il lance la correction », « À-faire ajouté à la liste du projet »), the text clears and the choice goes back to « Dev maintenant »; a refused or failed action keeps the text and the choice, its reason above « Envoyer ».
- project ~ BR-08 — « …read, and written only to remove an idea converted into a to-do item (`todo` BR-05)… » → « …read, and written only to append an idea from the multi-action input (BR-09) and to remove an idea converted into a to-do item (`todo` BR-05)… »
- session ~ BR-28 — « …only on « Répondre » (`sessions-live` FR-71), on « Dans cette session »… » → « …only on « Répondre » (`sessions-live` FR-71), on « Dev maintenant » of the multi-action input (`project` BR-09), on « Dans cette session »… »
- dev-agent ~ BR-10 — « …a bug's fix from « Bugs » (`bugs` FR-05), a thread… » → « …a bug's fix from « Bugs » (`bugs` FR-05), a bug described in the multi-action input (`project` BR-09), a thread… »
- sessions-live ~ FR-71 — « …« Ce qui est attendu » in the detail of a session Selo Ops can resume (`session` BR-28) ends with « Répondre »… » → « …« Ce qui est attendu » in the detail of a session Selo Ops can resume (`session` BR-28), a dev agent and another orchestrator as FR-115 names them aside, ends with « Répondre »… »
- sessions-live + FR-115 — In the detail of a project's dev agent (`dev-agent` BR-01) or of another orchestrator (`session` BR-39) whose folder lies in a project (`project` BR-01), not archived, the multi-action input (`project` BR-09) on the session's project ends « Ce qui est attendu », whatever its state: « Dev maintenant » replies to that session as « Répondre » does (FR-71, FR-72), its usual replies shown with it, « Envoyer » disabled while the session cannot take a reply, with FR-66's reasons for « Dans cette session », « Mode CLI désactivé dans Réglages » while the CLI mode is off, and « Agent dev désactivé : active-le depuis sa ligne » while a dev agent is switched off (`dev-agent` BR-06); « Idée », « Bug » and « À faire » act on the project whatever the session's state.
- sessions-live ~ FR-88 — « …opens a menu: « Copier la commande de reprise »… » → « …opens a menu: « Ajouter une sous-session » on the sessions FR-102 names, « Copier la commande de reprise »… »
- sessions-live ~ FR-102 — « « Ajouter une sous-session », in the centre's action bar of an orchestrator… » → « « Ajouter une sous-session », in « Plus d'actions » (FR-88) of an orchestrator… »
- workbench + FR-24 — Under the header, above the segments and in every segment, the multi-action input (`project` BR-09) on the project: « Dev maintenant » replies to the project's dev agent as `sessions-live` FR-115 does, with its disabled reasons; while the project has no dev agent, « Dev maintenant » and « Bug » are disabled with « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui parler ou lui confier un bug » on hover, and while its dev agent's session is not in the sessions list, « Dev maintenant » alone with « Session de l'agent dev introuvable : rouvre-la depuis « Agent dev » dans Sessions live pour lui parler »; « Dev maintenant » disabled, the choice opens on « Idée », to which it also goes back; an idea or a to-do item added shows in its segment on its next read.
- workbench ~ FR-10 — « …a refused or failed read, land, removal, hand-off, to-do write or conversion is worded… » → « …a refused or failed read, land, removal, hand-off, to-do write, idea write, reply or conversion is worded… »
- workbench - Non-goal: « Writing a landing entry or an idea: selo writes the entries and the person the ideas; the Dashboard Projet removes an entry, and an idea only when it converts it into a to-do item (`project` BR-07, BR-08, `todo` BR-05). »
- workbench + Non-goal: « Writing a landing entry, editing or deleting an idea: selo writes the entries; the Dashboard Projet removes an entry, appends an idea (`project` BR-09) and removes one only when it converts it into a to-do item (`project` BR-07, BR-08, `todo` BR-05). »

## Business decisions
- The four actions, their targets, the toast, the clear and the reset, « Ajouter une sous-session » in « … », « Dev maintenant » and « Bug » disabled without dev agent → as the request says (stated by the person).
- Where an idea lands → scope « app », dated, title cut at a word before 80 characters (the input has no scope field; `app` is the ideas file's whole-app scope).
- « Dev maintenant » while the session cannot take a reply, or a dev agent switched off → « Envoyer » disabled with the reason, the other actions open (a reply stays a reply, as the person said; resuming a switched-off agent would undo its switch).
- Which details get it → a dev agent and any other orchestrator, not archived; the bug monitor keeps « Répondre » (the request names those two; « Bug » in an orchestrator without dev agent disabled as in the Dashboard).
- No dev agent in the Dashboard → the choice opens on « Idée » (a disabled default would block the input).

### Decided during build
- An orchestrator whose folder lies in no project → keeps « Répondre » (no project to write an idea, a bug or a to-do item to).
- The bug monitor in a detail → keeps « Répondre » with no check of its own: it is never recorded as an orchestrator nor a dev agent (review).

## Technical defaults
- Idea write → new `POST /v1/projects/{id}/ideas` `{text}`, read-changed-written in one synchronous step as the to-do writes; `## app` created at the bottom when absent, the line appended at its end, the rest kept.
- Idea line → `- {YYYY-MM-DD} — **{title}:** {text}`, a text of 80 characters or less `- {YYYY-MM-DD} — {text}`; newlines folded to spaces (one idea per line).
- « Bug » → the existing hand-off, request `Fix this bug: {text}`, title the cut text, no origin; « À faire » → the existing to-do add; « Dev maintenant » → the existing reply with the session's `runId` (the Dashboard: the dev agent's session from the sessions list it already reads).
- Web → one shared input component (the shared `Segmented` for the choice), used by the detail in `ReplyForm`'s place and by the Dashboard Projet; the cut title a pure helper shared by idea and to-do.

### Decided during build
- Where the idea write lives → the to-do feature, beside the idea conversion that already writes `.planning/ideas.md` (one place writes the file; the cut title shared with the conversion's).
- The cut title's end → « … » after the cut, as the conversion's title (`todo` BR-05) (one cut for both).
- The day of the idea → the server clock's UTC date, as a to-do item's launch day (same rule as the other written days).
- An ideas file absent → created with a `# Ideas` heading, then `## app` and the line (the planning file's heading; no intro invented).
- A short text holding a colon → written as typed, read back with its first part as title by the ideas reader (`project` BR-08's plain form); the route returns the idea as a read gives it (no second format to keep in step).
- Where the web input lives → the Dashboard Projet's feature (`MultiActionInput`, `multiAction.ts`, `useMultiAction`), the sessions detail importing it (its writes are the project's; one place for both pages).
- Greyed choices → the shared `Segmented` takes an option's `disabled` and its `title` on hover (the skin's recipe, a disabled button's opacity).
- The detail's dev agent → the agent whose `projectId` is the session's, the writes on its `targetId`, else on the project holding the session's folder (the agents list already names both ids).
- « Dev maintenant » in the detail → the input's own reply mutation, its refusal worded as « Répondre »'s (one detail shows at a time).
- The Dashboard's « Dev maintenant » with a dev agent recorded but its session not listed → greyed with its own reason, no word of a bug, « Bug » open (the hand-off needs only the record; review).
- The CLI mode unread → « Envoyer » of « Dev maintenant » blocked with « Mode CLI désactivé dans Réglages », as « Répondre » hides then (one reason for both).
- The opening choice → follows the dev agent until the person picks one (the sessions read after the window opens).
- « Ajouter une sous-session » in « … » → only where « … » shows, so not on a launch the export has not seen yet (FR-80 offers only « Arrêter » and « Écran » there).
- The demo's orchestrator that is no dev agent → ledger-api's free « Export CSV des factures » session recorded as one (the demo's only orchestrator was harbor-mobile's dev agent; ledger-api has no dev agent, so « Bug » shows greyed; no links that would move BR-39's ranking; browser test).

## Stages
1. api — `feat(multi-action-input): api — an idea appended to .planning/ideas.md`
2. web — `feat(multi-action-input): web — « Dev maintenant », « Idée », « Bug », « À faire » input in the dev agent, orchestrator and Dashboard Projet, « Ajouter une sous-session » in « … »`

## Tests
- api: Vitest — the append (section created when absent, line at its end, rest of the file kept, short-text form, newlines folded, created file), blank or too long text 400, unknown project 404; the demo planning writes it.
- web: Vitest on pure modules — the cut title, each action's enabled state and reason (no dev agent, switched off, cannot reply, CLI off), the opening choice, the reset after a non-Dev success; no component test (web `CLAUDE.md`).
- browser: demo — dev agent and orchestrator details, the Dashboard Projet with and without dev agent: each action's toast, clear and reset; « Ajouter une sous-session » in « … »; 1280, 640 and 360 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
