# Free session

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live ~ FR-45 — « In « Simple », « Comment ? » chooses among three cards, … « Orchestrer » (FR-90) and, smaller and last, « Je reste là » (pilot: selo picks the lane and asks its questions); » → « In « Simple », « Comment ? » chooses among four cards, the one chosen last (FR-49), « Confier à l'agent » the first time: « Confier à l'agent » (pilot autonome: selo picks the lane and goes to the end with no question), « Orchestrer » (FR-90) and, smaller, on a row of their own, « Je reste là » (pilot: selo picks the lane and asks its questions) and « Libre » (« Une question, un échange : sans skill selo ni orchestration »); »
- sessions-live ~ FR-47 — « « Orchestrer » reading as FR-90 says; in « Avancé », » → « « Orchestrer » reading as FR-90 says, « Libre » giving the request alone; in « Avancé », »
- sessions-live ~ FR-90 — « the foot's command reads the request then « + consignes d'orchestrateur de Selo Ops » » → « the foot's command reads the request, then « + échange de la session libre » while one is attached (FR-96), then « + consignes d'orchestrateur de Selo Ops » »
- sessions-live + FR-96 — « Orchestrer la suite », in the centre's action bar of a session whose type of work reads « libre » (`session` BR-22) and whose project the export holds (`project` BR-01), opens the « Nouvelle session » window in « Simple » on « Orchestrer », in that project, with the card « Échange transmis · {nom ou demande de la session} » above the request field and its « Retirer », and the request filled with « Mets en œuvre ce que l’échange a conclu », so that what a free session settled becomes work without being restated; the orchestrator starts as a session of its own (`session` BR-43); disabled with FR-60's reasons while the CLI mode is off or unread.
- session ~ BR-39 — « An orchestrator is a session Selo Ops launches with the person's request first, then its orchestrator instructions » → « An orchestrator is a session Selo Ops launches with the person's request first, then the exchange of a free session when one is attached (BR-43), then its orchestrator instructions »
- session + BR-43 — The exchange a free session hands an orchestrator (`sessions-live` FR-96) is read at the launch from that session's own transcript (BR-27), a session of the same project: the person's and Claude's texts in order, tool calls, pastes and images left out, the newest kept within 10 000 characters, a cut marked with the session's id so that the orchestrator can read the older part through Selo Ops; the launch links the two sessions in no way (no parent, BR-38) and leaves the free session as it is; an exchange that cannot be read, or a request too long to leave it room in the first prompt, fails the launch with its reason.

## Business decisions
- Where does « Libre » go? → A fourth card of « Simple », beside « Je reste là » on the small row; the request alone, no « Nouveau worktree », no « Reprendre » (what « Avancé »'s « Session libre » already does; a third mode would duplicate the window).
- Which sessions offer « Orchestrer la suite »? → Every session whose type of work reads « libre », started from the card or not (the export cannot tell how a free run started; a free run is the case).
- How is the context passed? → The exchange's text in the orchestrator's first prompt, newest kept, the cut naming the session to read the rest (no fork of the Claude Code conversation: unproven for background sessions, and the orchestrator needs what was said, not the tool calls).
- Linked to the free session? → No: a separate session, no parent (the request asks for a separate one; a parent would list it under the free session and bring the children's archive, BR-40).
- The request? → Still required, filled with « Mets en œuvre ce que l’échange a conclu », editable (it names the session in the list and Remote Control).

### Decided during build
- A free session running a selo skill (« libre › review », « libre › mockup »)? → No « Orchestrer la suite »: its type of work reads more than « libre » (FR-96's own words, `session` BR-22).
- The exchange attached, then another card or another project chosen? → Sent only while « Orchestrer » is chosen (its card shown with « Orchestrer » in « Simple » and in « Avancé »); dropped when the project changes (the API refuses another project's session).

## Technical defaults
- Contract → an optional launch field naming the free session; the API reads and composes the exchange, the web never carries the transcript.
- Size → the exchange at most 10 000 characters, and less when needed so that the whole first prompt stays under 28 000 (it is an argument of `claude`, under Windows' 32 767 command-line limit).
- Checks → a session of another project or with no readable transcript: 400 with its reason; unknown: 404.
- Opening the window from the button → a preset (project, card, request, attached session) that changes nothing remembered (FR-49).
- Remembered card → « Libre » kept as the card chosen last like the others; old values still parse.
- Demo → a seeded free session shows the button.

### Decided during build
- A free session's exchange on a launch that is no orchestrator? → Refused, 400 (`session` BR-43 hands it to an orchestrator only).
- What « the exchange » reads? → The newest page of the conversation reader of `session` BR-27 (its last 200 messages), their text parts only; the newest messages kept whole, a newest message alone too long cut at its start, marked « … »; the cut mark gives the offset to page back from (reuse of the existing reader, no second transcript parser).
- How is the size counted? → As Windows' command line counts it, a quote or a backslash twice (Node escapes them), so that 28 000 holds after escaping.
- « A session of the same project »? → The free session's folder is, or lies in, the project's base checkout or one of its worktrees, the deepest checkout winning (a project nested in another's folder is its own), as the window matches a folder to its project (the sessions list's project id and the launch's project id are not the same key).
- A request so long that no text of the exchange fits beside it on the command line? → 400 `exchange_no_room`, « La demande est trop longue pour y joindre l’échange : raccourcis-la. » (an exchange with no text would break BR-43's promise silently; BR-43's delta line names this failure).
- The project check of the button (FR-96) → the projects list is read while a free session's detail shows, so that a free session in a folder no project holds offers no « Orchestrer la suite ».
- Demo → the free session « Pourquoi le build du front casse depuis ce matin ? » (selo-ops) gets a short transcript; the demo's CLI mode stays off as before, the browser test turns it on.
- FR-49 with a preset → only the choice the person changes in the window is remembered, « Mode auto » included, never the preset's mode or card.
- The two API refusals → their own French messages under the recap (« La session libre est dans un autre projet… », « L’échange de la session libre n’a pas pu être lu. »).

## Stages
1. api — `feat(free-session): api — an orchestrator can start from a free session's exchange`
2. web — `feat(free-session): web — « Libre » in the new session window, « Orchestrer la suite » from a free session`

## Tests
- api: launch with the free session — the first prompt holds the request, the exchange, then the instructions; tool calls left out; a long exchange keeps the newest within budget with the cut mark and id; another project's session or no transcript → 400, unknown → 404; a launch without it is unchanged; no parent recorded.
- web: `newSession.test.ts` — « Libre » gives the request alone (no `— worktree`, no `— autonomous`); `parsePrefs` keeps « Libre »; the preset opens on « Orchestrer » with the exchange attached, the foot reading « + échange de la session libre », « Retirer » drops it; the button shows only on a « libre » session in a project.
- browser: demo, 1280 px and 375 px — the « Libre » card and its command; « Orchestrer la suite » on a free session opens the window with the exchange card and the filled request; the recap and « Lancer »; the button absent on a pilot session.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: not run (Chrome asks the person to choose between two connected browsers, no question in autonomous mode; the demo's launch from the free session checked through its API)
- [x] Spec merged
