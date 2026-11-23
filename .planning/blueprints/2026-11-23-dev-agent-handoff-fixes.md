# Dev agent hand-off fixes

Pages: `workbench` · Domain: `dev-agent`, `todo` · Components: `api`, `web`

## Spec delta
- todo ~ BR-04 — « … stays in the list until the person deletes it, and is never handed again. » → « … stays in the list until the person deletes it, and is never handed again, unless the event handing it is dropped unsent (its dev agent archived or forgotten, `session` BR-42, `dev-agent` BR-02): the item then reads not launched again and can be handed again. »
- dev-agent ~ BR-10 — « … a project with no recorded dev agent refuses it (a dev agent switched off keeps it, BR-06); a bug is refused while an event handing its fix waits unsent, and … » → « … a project with no recorded dev agent refuses it (a dev agent switched off keeps it, BR-06), and the answer says whether the work goes once its wait passed or is kept, its dev agent switched off (BR-06) or « En pause » (BR-09); an idea is refused while an event handing it waits unsent, a bug while an event handing its fix waits unsent or, once sent, until its fix session starts or 30 minutes passed, and … »
- workbench ~ FR-16 — « … hands the idea's title and text, as « Lancer » fills them, to the project's dev agent (`dev-agent` BR-10), with the toast « Idée confiée à l'agent dev : il la lance aussitôt », a refusal said in the toast « Idée non confiée : {raison} »; … » → « … hands the idea's title, once, and its text to the project's dev agent (`dev-agent` BR-10), with the toast « Idée confiée à l'agent dev : il la lance aussitôt », or « Idée gardée pour l'agent dev : elle lui sera envoyée à sa reprise » when the dev agent keeps it, a refusal said in the toast « Idée non confiée : {raison} », a second hand-off of the same idea refused while the first waits unsent (« cette idée attend déjà l'agent dev »); … »
- workbench ~ FR-22 — « … with the toast « À-faire confié à l'agent dev : il le lance aussitôt », a refusal … » → « … with the toast « À-faire confié à l'agent dev : il le lance aussitôt », or « À-faire gardé pour l'agent dev : il lui sera envoyé à sa reprise » when the dev agent keeps it (`dev-agent` BR-10), the item launched either way (`todo` BR-04), a refusal … »
- workbench ~ FR-32 — « … with the toast « Correction confiée à l'agent dev », a refusal … » → « … with the toast « Correction confiée à l'agent dev », or « Correction gardée pour l'agent dev : elle lui sera envoyée à sa reprise » when the dev agent keeps it (`dev-agent` BR-10), a refusal … »
- workbench ~ FR-34 — « … one whose turn ended on a question when the person relaunches it getting them all at once, … » → « … one whose turn ended on a question in its text when the person relaunches it getting them all at once, one waiting on its question tool's answer (`session` BR-54) getting them once the person answered it, never counted as sent before, the toast then reading « L'agent dev attend ta réponse à sa question : {n} merge(s) lui seront envoyé(s) ensuite », … »

## Business decisions
- Hand-off kept for a dev agent switched off or « En pause » (point 6) → the item, the check and the idea still count as handed; only the toast says « gardé … envoyé à sa reprise » (the loss is covered by todo BR-04's release)
- « Relancer l'agent dev » while the agent waits on its question tool (point 2) → never interrupt or release that question: the merges stay queued and go once the person answered, the toast saying so (session BR-42: a question is never buried under events)
- A bug's fix sent but whose fix session never starts (point 5) → the guard lifts after 30 minutes, or at once if the event is dropped unsent (a dev agent that never launches must not block the bug for good)
- What an archived dev agent's dropped work releases (point 1) → a to-do item reads not launched again; an idea has no mark and a bug's guard lifts with its dropped event, nothing else to undo

## Technical defaults
- A work event carries its origin (kind, key, project id), optional so that a queue stored before still parses; the project id is on the event because the dev agent's record is forgotten before its queue is dropped
- The drop of an archived or forgotten orchestrator's queue tells the to-do service which items to un-launch (a late-bound callback, no new dependency cycle)
- The same-origin guard (`already_queued`) is checked and added in one change of the orchestrator store, as the bug's is; a bug's sent mark lives in Selo Ops' own data with its time, cleared at its fix launch
- isQueued counts a land as waiting when a queued `train` holds its worktree, commit and mode; the relaunch's past-question pass is tied to the dev agent's run id, so a reply (new run) or any other state ends it
- A train's event lines list its entries once and cut them to fit (session BR-42), so that a 50-entry train (session BR-56's cap) always sends; a batch that would send no event is never sent
- The idea's hand-off sends its title alone in `title` and its text alone in `request`; « Lancer »'s prefill (FR-09) stays « titre : texte »
- The hand-off, the to-do launch and the relaunch answers gain a field (`isHeld`, `isHeldByQuestion`): `openapi.json` regenerated by the api stage's handoff

### Decided during build
- How the relaunch tells a question tool's wait from a question in its text → the dev agent's `replyBlock` `waiting` (`session` BR-54), never its state, which both share (a text question leaves it repliable)
- The relaunch's `count` while a question tool holds the events → every entry waiting, as the pass of a text question counts them (the toast says how many go after the answer)
- Where the bug's sent mark lives → `app_settings`' `devAgentFixesSent` (`{bugId: sentAt}`), owned by the bug service: written once the batch's reply returned, pruned past 30 minutes, cleared by the fix launch; checked before the queue's change, not inside it (shortcut: a send landing between the check and the change lets a second hand-off through; the dev agent's launch then meets `bug_not_open` once the first fix started)
- « En pause » for `isHeld` → the dev agent's listed session `stopped` with `isStopped` (Selo Ops stopped it, `dev-agent` BR-09); a dev agent stopped on its own error is not held
- A train too long for one prompt → subjects cut to the room left, then dropped, then branches dropped; the worktrees, the body and the command stay whole; 50 worktree names near their 100-character bound still overflow and the line is then cut (shortcut, upgrade if seen)
- A batch holding no event → logged and skipped, never sent; no route test, since the train's cut leaves no event that cannot fit
- The relaunch's toast when `isHeldByQuestion` → the question's toast wins over « attendent déjà » (the API then counts every entry waiting, so it is never 0)

## Stages
1. api — `fix(dev-agent-handoff-fixes): api — hand-offs released on drop, guarded, told when kept; relaunch past the question tool and queued trains`
2. web — `fix(dev-agent-handoff-fixes): web — idea hand-off with its title once, kept and question-held toasts`

## Tests
- api: (1) a to-do handed to a dev agent « En pause », the agent archived, ticks run: the event is gone, the item reads not launched, a new launch is accepted; (2) relaunch while the agent's question tool waits: no resume, no prompt, `isHeldByQuestion`, the events sent after the answer; (3) a queued train holding the entry: relaunch adds no land and says « attendent déjà »; a relaunch past a text question, then the person's reply and a later question: the events are held; a 50-entry train: one prompt holding its event, never an empty one; (4) the same idea handed twice before the send: 409 `already_queued`, the work's request names the title once; (5) a bug's fix sent: a second hand-off is 409 until its fix session starts or 30 minutes pass, 202 after the event is dropped; (6) `isHeld` true for an agent switched off or « En pause », false for one at rest, on the hand-off and the to-do launch
- web: `workbenchView.test.ts`: the idea's hand-off body (title once, none for an untitled idea), the toast picked from `isHeld` and `isHeldByQuestion`, `already_queued` worded for an idea
- browser: demo, dev agent switched off: « Lancer un dev » shows the kept toast and « Lancé le … »; « Confier au dev » twice on one idea: the second refused; at 1280 and 360 px

## Changelog
- Corrigé — Un à-faire confié à l'agent dev redevient lançable si l'agent est archivé avant de l'avoir reçu ; une idée ou une correction de bug ne se confie plus deux fois ; le message dit quand le travail est seulement gardé pour un agent en pause ; « Relancer l'agent dev » n'annonce plus un envoi qui n'a pas eu lieu et ne double plus un train déjà en file.

## Non-goals
- bugs FR-05's « Il la lance aussitôt » and the multi-action input's bug toast (`project` BR-09): the same false promise, not listed; every other finding of the review (merge, recette, window, files)

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
