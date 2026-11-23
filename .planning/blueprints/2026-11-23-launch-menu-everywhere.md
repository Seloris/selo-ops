# Launch menu everywhere

Pages: `workbench`, `sessions-live` · Domain: `project`, `researcher`, `dev-agent`, `ticket` · Components: `api`, `web`

Every control that launches a dev gets the chevron of the dev launch button (`workbench` FR-53): « I expected this window on every way I can launch a dev ».

## Spec delta
- workbench ~ FR-53 — « A dev launch button, wherever a dev goes to the dev agent (the launcher's « Lancer… », FR-37, a ticket's « Lancer un dev » or « Lancer la correction », FR-44, FR-48, `bugs` FR-05, FR-11, `sessions-live` FR-107), is double: » → « A dev launch button, wherever a dev is launched (the launcher's « Lancer… », FR-37, a ticket's « Lancer un dev » or « Lancer la correction », FR-44, FR-48, « Créer et lancer un dev » or « Créer et lancer la correction », FR-46, a recette's « Confier la correction », FR-32, `bugs` FR-05, FR-11, `sessions-live` FR-107, a research's « Oui, l’envoyer à {projet}/dev », `sessions-live` FR-131, the multi-action input's « Envoyer » while « Dev maintenant » or « Bug » is chosen, `project` BR-09, and an « Action suivante » that runs a dev, `sessions-live` FR-149), is double: »
- workbench ~ FR-48 — « …« Approfondir (recherche) » (`ticket` BR-10) and « Lancer… » for an idea, the « Nouvelle session » window on its title and text, « Archiver »… » → « …« Approfondir (recherche) » (`ticket` BR-10) and, for an idea, « Lancer un dev », a dev launch button (FR-53) that hands it to the dev agent (`ticket` BR-06) with the same toast, disabled while the project has no dev agent, « Archiver »… »
- ticket ~ BR-06 — « « Lancer un dev » and « Lancer la correction » hand a dev or bug ticket to the project's dev agent… » → « « Lancer un dev » and « Lancer la correction » hand a dev, idea or bug ticket to the project's dev agent… »
- ticket ~ BR-06 — « …; an idea is accepted as a dev ticket before it is launched. » → « …; an idea goes as it is, its text and scope as the request, and stays an idea. »
- workbench ~ FR-46 — « …a dev or a bug also offers « Créer et lancer un dev » or « Créer et lancer la correction » (`ticket` BR-06), disabled while… » → « …a dev or a bug also offers « Créer et lancer un dev » or « Créer et lancer la correction » (`ticket` BR-06), a dev launch button (FR-53) whose choices go with the ticket's launch, disabled while… »
- workbench ~ FR-32 — « Each « KO » check offers « Confier la correction », which hands the project's dev agent a work fixing it (`dev-agent` BR-10): » → « Each « KO » check offers « Confier la correction », a dev launch button (FR-53), which hands the project's dev agent a work fixing it, with the person's launch choices (`dev-agent` BR-10, BR-12): »
- sessions-live ~ FR-131 — « …« Oui, l’envoyer à {projet}/dev », « Oui, la noter dans les idées »… » → « …« Oui, l’envoyer à {projet}/dev », a dev launch button (`workbench` FR-53), « Oui, la noter dans les idées »… »
- sessions-live + FR-149 — An « Action suivante » command that runs a dev (`/selo-flow:pilot`, `/selo-flow:fastlane` or `/selo-flow:build`) has a dev launch button (`workbench` FR-53) holding « Modèle », « Un seul commit par travail » and « Sans test navigateur » alone, the command naming its lane: in the detail its menu opens on FR-66's « Dans cette session » and « Dans une nouvelle session », the default chosen, « Modèle » disabled with « La session garde son modèle » while « Dans cette session » is chosen, its grey line the command as it goes and where; on a card, « Lancer » is that button, launching where FR-66 launches by default; the options chosen are added to the command in pilot's order before its `--worktree`, those it holds already not repeated, the model given to the new session; launched with options it stays the same command for FR-89's mark and question; the row's icon button keeps its click (FR-21), no chevron; any other command keeps FR-66's button.
- sessions-live ~ FR-66 — « …its chevron opens « Où lancer ? »: « Dans cette session »… » → « …its chevron opens « Où lancer ? » (a command that runs a dev: FR-149's menu): « Dans cette session »… »
- project ~ BR-09 — « …as a reply to the session its page names (`session` BR-28); « Libre »… » → « …as a reply to the session its page names (`session` BR-28), followed by the person's launch choices (`dev-agent` BR-12); « Libre »… »
- project ~ BR-09 — « …« Bug » hands the project's dev agent a work fixing the bug the text describes (`dev-agent` BR-10), disabled… » → « …« Bug » hands the project's dev agent a work fixing the bug the text describes, with the person's launch choices (`dev-agent` BR-10, BR-12), disabled… »
- researcher ~ BR-04 — « …« Oui » on a « Développement » hands its title and text to the project's dev agent (`dev-agent` BR-10)… » → « …« Oui » on a « Développement » hands its title and text, with the person's launch choices (`dev-agent` BR-12), to the project's dev agent (`dev-agent` BR-10)… »
- dev-agent ~ BR-12 — « …carries them in its event: a lane… » → « …carries them in its event, or after its text for a « Dev maintenant » reply (`project` BR-09): a lane… »

## Business decisions
- Buttons in scope → added: « Action suivante » (detail, card), a research's « Oui, l’envoyer », « Créer et lancer », a recette's « Confier la correction », « Dev maintenant » and « Bug »; left out: merge, launching a recette, the list row's icon (no room), « Accepter en dev » (launches nothing; the dev ticket's « Lancer un dev » follows), « Faire un autre retour » (a plain session with its « Modèle »), starting an agent (not a dev) (person's request)
- An idea's « Lancer… » → « Lancer un dev », a dev launch button handing the idea ticket straight to the dev agent, no « Nouvelle session » window, no « Accepter en dev » first; it reads « En cours » like a launched dev; on its detail only, its card unchanged (person's decision: they dislike « Nouvelle session » for it; the card's launch stays FR-44's accepted dev or bug)
- « Action suivante »'s menu → « Modèle », single commit and no browser only, the place choice merged at its top (the command already names its skill and blueprint; one chevron, not two)
- A recette's « Confier la correction » → in (it launches a fix dev; « recette stays out » read as launching a recette run)
- « Dev maintenant » → in, its choices after the reply's text in BR-12's words (it is how the person launches a dev from the dev agent's detail; another orchestrator reads the same line)

## Technical defaults
- An idea goes through the ticket's launch (its number travelling, handed once, « En cours »), not a bare work hand-off: `POST /dev-agent/work` accepts `origin: idea` but nothing reads it, and only the ticket's launch moves the ticket; the idea's request is its text then « Scope: {scope} »
- `SettleProposal` gains an optional `DevLaunch`, taken only by a « Oui » on a « Développement » (ignored otherwise) and passed to the dev agent's hand-off
- The recette's fix hand-off route takes an optional `DevLaunch` body, carried in the work event as the ticket's launch is
- The reply body gains an optional `DevLaunch`: the API appends the event's launch line (one shared wording) after the text, outside its 2000 characters
- « Action suivante » options → added by the web to the command, the model in the new session's launch body; FR-89's record and mark key on the command as listed, options aside
- The detail's merged menu drops « Copier la commande » (the « Copier » icon stays beside); `DevLaunchButton` takes an optional place section rather than a second component
- `ProposalActions` carries the launch defaults, supplied by both pages that show proposals (`projects` FR-21, `sessions-live` FR-130)
- Multi-action input: the split replaces « Envoyer » while « Dev maintenant » or « Bug » is chosen; Ctrl+Entrée and the usual replies send with the defaults
- Grey lines: « Confié à l’agent dev : « … » » for a hand-off, as the ticket launches and bug fix buttons already read and as its toast says (« Confié à {projet}/dev » only for a proposal's « Oui »), « Envoyé à {session} » for « Dev maintenant », the command with its place for « Action suivante »

### Decided during build
- Where a reply's launch line goes → after its text, before the attached files' references (BR-12 says « after its text »; the references stay last, as `session` BR-55 has them)
- An idea ticket's request without a « text » → its « description », then its title, as a dev ticket's (a type switched keeps its other fields, `ticket` BR-02)
- The `idea_not_accepted` refusal → dropped from the ticket launch's contract; the web's error key for it goes with stage 2
- An « Action suivante » with no `--worktree` → its options appended at its end (FR-149 places them before `--worktree` only)
- FR-89's mark of a command launched with options → `--single-commit` and `--no-browser` set aside on both sides of the match (the API records the command as sent, options included)
- « Modèle » on a card's « Lancer » → held as in the detail while its default place is « Dans cette session » (a resumed session keeps its model)
- The multi-action « Bug »'s grey line → « Confié à l’agent dev : « {text cut as its title} » », as the hand-off's title is cut
- An idea handed (`handedAt` set) but still « À trier » or « Accepté » → « Accepter en dev », « Approfondir (recherche) » and « Archiver », no second « Lancer un dev » (the API refuses it, `already_launched`)
- A local launch merged into the list's (FR-89) → keyed on the command with `--single-commit` and `--no-browser` aside, as the mark is, so one step holds one launch

## Stages
1. api — `feat(launch-menu-everywhere): api — idea ticket launch; launch choices on a proposal's « Oui », a recette's fix hand-off and a reply`
2. web — `feat(launch-menu-everywhere): web — dev launch button on Action suivante, idea, proposals, new ticket, recette fix and multi-action input`

## Tests
- api: an idea ticket's launch hands its text and scope with its number and choices, reads « En cours », a second launch refused; a settled development with choices hands them over, ignored on an idea or a « Non »; the recette fix's event carries its choices; a reply with choices ends with the launch line, without them unchanged
- web: Vitest on the pure modules: a next command's options (pilot's order, before `--worktree`, none repeated, review and try not dev commands), the model's reason under « Dans cette session », FR-89's mark matching a command launched with options, an idea's actions (« Lancer un dev » until handed); no component test (web `CLAUDE.md`)
- browser: demo — an idea ticket's « Lancer un dev » plain (toast, « En cours ») and its menu; detail « Action suivante » menu (place, model disabled here), card « Lancer » menu, a proposal's « Oui » menu, « Créer et lancer » menu, multi-action « Bug » and « Dev maintenant » menus, a recette's « Confier la correction » menu; 1280 and 360 px

## Progress
- [x] Stage 1 — api · files: api/src/features/tickets/tickets.service.ts, api/src/features/tickets/tickets.schema.ts, api/src/features/questions/questions.schema.ts, api/src/features/questions/questions.routes.ts, api/src/features/questions/questions.service.ts, api/src/features/qa/qa.schema.ts, api/src/features/qa/qa.routes.ts, api/src/features/qa/qa.service.ts, api/src/features/sessions/sessions.schema.ts, api/src/features/sessions/sessions.orchestrators.ts, api/src/features/sessions/sessions.service.ts, api/openapi.json, api/test/tickets/tickets.routes.test.ts, api/test/questions/questions.routes.test.ts, api/test/qa/qa.routes.test.ts, api/test/sessions/sessions.reply.routes.test.ts
- [x] Stage 2 — web · files: web/src/api/schema.d.ts, web/CLAUDE.md, web/src/shared/lib/i18n/fr.json, web/src/features/workbench/ui/board.ts, web/src/features/workbench/ui/board.test.ts, web/src/features/workbench/ui/devLaunch.ts, web/src/features/workbench/ui/devLaunch.test.ts, web/src/features/workbench/ui/DevLaunchButton.tsx, web/src/features/workbench/ui/DevLaunchButton.module.css, web/src/features/workbench/ui/workbenchView.ts, web/src/features/workbench/ui/TicketDetail.tsx, web/src/features/workbench/ui/NewTicketDialog.tsx, web/src/features/workbench/ui/QaParts.tsx, web/src/features/workbench/ui/MultiActionInput.tsx, web/src/features/workbench/data/useWorkbench.ts, web/src/features/workbench/data/useMultiAction.ts, web/src/features/workbench/pages/WorkbenchModal.tsx, web/src/features/projects/ui/ProposalList.tsx, web/src/features/projects/data/useQuestions.ts, web/src/features/projects/pages/ProjectsPage.tsx, web/src/features/sessions/ui/nextLaunched.ts, web/src/features/sessions/ui/nextLaunched.test.ts, web/src/features/sessions/ui/NextAction.tsx, web/src/features/sessions/ui/SessionDetail.tsx, web/src/features/sessions/ui/SessionCards.tsx, web/src/features/sessions/ui/SessionList.tsx, web/src/features/sessions/data/useReplySessionMutation.ts, web/src/features/sessions/pages/SessionsLivePage.tsx
- [x] Review
- [x] Browser test
- [x] Spec merged
