# Sub-sessions

Pages: `sessions-live` · Domain: `session`, `worker` · Components: `api`, `web`

## Spec delta
- session + BR-38 — A session has a parent when Selo Ops' launch started it for another session: from « Dans une nouvelle session » of that session's « Action suivante » (`sessions-live` FR-66), or because that session, an orchestrator (BR-39) or the worker (`worker` BR-05), named itself in the launch as the parent; Selo Ops records the link at the launch, once Claude Code names the new session's id (BR-24), and keeps it for good; a session started any other way (a terminal, the desktop app, a session's own `claude`) has no parent; a subagent is no session: it stays in its session's « Sous-agents » and « Déroulé de la session » (`sessions-live` FR-19, FR-41).
- session + BR-39 — An orchestrator is a session Selo Ops launches with the person's request first, then its orchestrator instructions (`sessions-live` FR-90): the person talks to it alone; it does no project work itself and starts each piece of work as a child session through Selo Ops' launch, itself named as the parent, `/selo-flow:pilot {demande} --autonomous` in auto mode, in the project checkout or worktree the work belongs to; it reads its children's states from Selo Ops when the person asks or before it reports; Selo Ops never resumes it on a child's end.
- session + BR-40 — A child session whose launch named its parent (an orchestrator's or the worker's, BR-38) is archived by Selo Ops, without being stopped, when its state enters « Job done » as Selo Ops' watch reads it (`app` FR-15), so that finished children leave the list's own rows, an open parent keeping them greyed and last under it (`sessions-live` FR-91); a child in any other state, a child started from an « Action suivante » (its own « Action suivante » carries the chain's next step), and a state entered while Selo Ops is not running are left as they are; a child the person unarchives is archived again only when a new run of it enters « Job done ».
- session ~ BR-08 — « nothing is archived on its own. » → « nothing is archived on its own but the worker's handled session (`worker` BR-07) and a child session done (BR-40). »
- session ~ BR-01 — « its own data (archives, notes, names, » → « its own data (archives, notes, names, parent links, »
- session ~ BR-24 — « the sub-sessions the person chose (`worker` BR-02, BR-05), while » → « the sub-sessions the person chose (`worker` BR-02, BR-05), or for an orchestrator, the child sessions it asks for (BR-39), while »
- worker ~ BR-05 — « each chosen proposal starts as its own sub-session through Selo Ops' launch (`session` BR-24), » → « each chosen proposal starts as its own sub-session through Selo Ops' launch (`session` BR-24), the worker named as its parent (`session` BR-38), »
- sessions-live + FR-90 — « Orchestrer » (tag « orchestrateur »), a chip of « Avancé »'s « Faire » after « Confier à l'agent », starts an orchestrator (`session` BR-39): « Une session à qui tu parles seule : elle lance chaque travail en sous-session et range celles finies »; the request is required, the foot's command reads the request then « + consignes d'orchestrateur de Selo Ops », and « Lancer la session » goes through the launch recap (FR-61) as any other.
- sessions-live ~ FR-46 — « « Confier à l'agent » (pilot autonome, chosen when the window opens), » → « « Confier à l'agent » (pilot autonome, chosen when the window opens), « Orchestrer » (FR-90), »
- sessions-live + FR-91 — A session with a parent (`session` BR-38) shows right under its parent's row whenever the parent shows in the same list or block, as its own row (FR-11, FR-82) indented one step per level after a « ↳ », its project shown when it differs, its archived children greyed (FR-10) and last; the parent's row gains a chevron with « {N} sous-sessions », unfolded at first, that folds them; a parent sorts and groups by the most urgent state of itself and its children not archived (FR-04, FR-09); a child whose parent does not show there (filtered out, closed and hidden, archived while the child is not, gone) shows on its own, so that no child waiting on the person is ever buried; in Cartes, the parent's card lists its children instead, one line each: the state's dot, the title, the age, a click opening it.
- sessions-live ~ FR-17 — « opened, it lists the archived sessions in the current view. » → « opened, it lists the archived sessions in the current view, those shown under their parent (FR-91) aside. »
- sessions-live + FR-92 — The centre of a parent shows « Sous-sessions », after « Action suivante », its children oldest first, each with its state's badge, its title and its age, a click opening it; the centre of a child shows « Lancée par {titre du parent} » under its project, a click opening the parent, left out when the parent is not listed.

## Business decisions
- Which children? → Separate sessions started for another session (b), not subagents (a): subagents already sit in their session's export, « Sous-agents » and « Déroulé » (an autonomous pilot is already one session).
- Where does the link come from? → Selo Ops' own launch record (« Action suivante » in a new session, an orchestrator, the worker): the export carries no parent id today; sessions started outside Selo Ops' launch stay parentless until selo-feed exports one (open point).
- What is an orchestrator? → A session Selo Ops launches with its instructions after the request, started from « Avancé »'s « Orchestrer », not a new selo-flow skill (outside this repo); it is not resumed on a child's end (a resume would cut into the person's own exchange, `session` BR-28 allows one reply per run).
- Which children archive themselves? → Those launched by an orchestrator or the worker, on « Job done » only, without a stop; a child from an « Action suivante » never (its own « Action suivante » is the chain's next step); any other state stays listed, it waits on someone.
- How does the tree show? → In the list, children nested under their parent and unfolded, the parent ranked by its most urgent child; lines in the parent's card; « Sous-sessions » and « Lancée par » in the detail.

### Decided during build
- BR-40 said finished children « leave the list » while FR-91 shows an open parent's archived children greyed and last → FR-91 kept: they leave the list's own rows, counts and ranking, and stay greyed under an open parent; BR-40's line reworded so (the more specific line wins; folding the parent hides them).
- A child of another project, grouped by project? → It shows in its parent's project block, its project shown on its row, and counts in that block's « à traiter » (FR-91 puts it under its parent).
- What does a parent's card list? → Every sub-session under it, grandchildren indented, each a line (the cards view has no row to indent).

## Technical defaults
- Storage → its own table, one row per child (child id, parent id, how: from an « Action suivante » or named by its parent, when), written by the launch in the same request once a session id is returned; a failed save logged, never fails the launch; the parent id is not checked against the list.
- Contract → the launch body gains an optional parent session id (an « Action suivante »'s `source` gives its session as the parent) and an optional orchestrator flag; every session, launched-not-seen ones included, carries its parent id; the web builds the tree; handoff regenerated.
- Orchestrator instructions → written by the API, request first so the title reads it; they share with the worker's prompt one fragment: the launch call with `$CLAUDE_CODE_SESSION_ID` as the parent (checked: it names the session's export file in a desktop session; empty → launched without a parent; shortcut: unverified in a `--bg` session, verify in build).
- Auto-archive → on the watch's tick, from the sessions whose state changed (as the worker's events), an archive on the child's current run; no stop (Claude Code ends the idle process itself).
- Tree → any depth, indentation capped at three steps; the fold kept in the page until reload.

### Decided during build
- Is `$CLAUDE_CODE_SESSION_ID` usable for a child to name its parent? → Yes: Claude Code sets it on every tool subprocess from the session's own id, whatever the session's kind (read in the CLI's subprocess environment, seen live in a desktop session); not run live in a `--bg` session, which would start a real one; empty → launched without a parent (the open point verified).
- How is an unexpanded variable caught? → `parentSessionId` is a session id (UUID) or empty: `$CLAUDE_CODE_SESSION_ID` sent literally is a `400`, the launching session sees it and retries; empty is no parent (the shell's empty variable must not fail the child's launch).
- A launch naming a parent and carrying an « Action suivante » source? → The named parent wins, recorded as named (the explicit link is the one asked).
- Where does the shared launch fragment live? → In the launches feature (`launches.prompt.ts`), used by the worker's prompt and the orchestrator's instructions; it asks for curl with a double-quoted body so the shell expands the variable (a single-quoted body would send its name).
- Which address does an orchestrator get? → The worker's API address (`config.worker.apiUrl`), the one the server already computes for its sub-sessions.
- Where does the auto-archive run? → On the watch's tick after the worker, whatever the worker's switches; a run archived once is kept in memory so a child unarchived and flickering back to « Job done » on the same run stays listed (shortcut: forgotten on restart, harmless since only a state change seen by the watch archives).
- Where is a parent's fold? → A small « ▾ {N} sous-sessions » line under its row (a button cannot sit inside the row's own button); the archived children counted in it.
- Order of the children in the list? → By urgency then the newest, archived ones last by their archive; a tree ties on its root's last update; a child shows only when it passes the filters itself.
- Block and « Fermées » counts? → The sessions not archived: an archived child under its parent is not counted.
- Selection mode? → Only what shows: the rows a fold leaves, in Cards the cards alone (a sub-session is a line of its parent's card).
- « Sous-sessions » in the detail? → A section folding as the others (`children` in the remembered folds), neutral hue with the robot icon, after « Action suivante ».
- « Orchestrer »'s colour and copy? → The pilot lane's violet (it starts autonomous pilots); « Copier » copies the request alone, what is sent, the instructions being Selo Ops' own.
- Indentation below 900 px? → 6 px a step instead of 18, so that a child's badge keeps its room at 375 px (seen in the browser test).
- Which demo rows? → An orchestrator session in harbor-mobile, parent of the autonomous pilot waiting on the person and of the fastlane at work.

## Stages
1. api — `feat(sub-sessions): api — parent links at launch, orchestrator instructions, finished children archived`
2. web — `feat(sub-sessions): web — sub-sessions tree and « Orchestrer » in « Nouvelle session »`

## Tests
- api: a launch with a parent id, or with an « Action suivante » source, records the link and the list carries it (a launched-not-seen session too); none gives null; a failed save keeps the launch; an orchestrator launch's command is the request then the instructions; the worker's prompt names its parent; the watch archives, unstopped, a named-parent child entering « Job done », not an « Action suivante » child, not one entering « Attend ta réponse », not an unarchived one again on the same run; the demo seed holds a parent with two children.
- web: Vitest on the tree: nested under the parent, a child with no parent in view on its own, archived children last and out of « Archivées », the parent ranked by its most urgent child; the « Orchestrer » command.
- browser (demo): the tree folds and unfolds, the parent ranked « à traiter » by its child, « Sous-sessions » and « Lancée par » open each other, the card's lines; indentation at 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
