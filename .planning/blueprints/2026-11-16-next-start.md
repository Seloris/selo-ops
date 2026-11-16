# Next start

Pages: `sessions-live` · Domain: `session` · Components: `web`

## Spec delta
- sessions-live ~ FR-21 — « … nothing is run: in the list, its icon button copies … and a click copies it with the toast of a copy; in the detail, its section, right below « Ce qui est attendu », displays the command in full and copies it on « Copier »; on a card, its button displays the command with « Copier ». » → « … in the list, its icon button copies … and a click copies it with the toast of a copy, or opens the start confirmation (FR-66) while « Lancer les sessions en CLI » is on (`settings` BR-05); in the detail, its section, right below « Ce qui est attendu », displays the command in full and copies it on « Copier »; on a card, its button displays the command with « Copier »; while the CLI mode is on, both add « Lancer » (FR-66) beside « Copier ». »
- sessions-live ~ FR-48 — « … each with its summary, its command and « Copier »; … » → « … each with its summary, its command, « Copier » and, while « Lancer les sessions en CLI » is on, « Lancer » (FR-66); … »
- sessions-live + FR-66 — « Lancer » on an « Action suivante » (FR-21, FR-48) opens a small confirmation « Lancer l'action suivante ? » giving the command in full, the folder the session starts in (the checkout, base or worktree, holding the session's folder, `project` BR-01) and « Mode auto » or « Permissions habituelles » as FR-61 last remembered it, with « Annuler » and « Lancer »; « Lancer », disabled while the start runs, starts a new session there with the command as its first prompt (`session` BR-24) and closes with the toast of FR-62; a start that fails, or a session whose folder lies in no project, keeps the confirmation open with the error above « Lancer »; the session it comes from is left as it is.
- sessions-live ~ FR-26 — « An archived session offers no « Action suivante ». » → « An archived session offers no « Action suivante », neither to copy nor to start; a closed one still offers it, so that a finished job's next step starts from it. »
- sessions-live ~ Non-goal: « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61), stops a CLI session (FR-64), archives, keeps a note and flags; it never sends a prompt to a session already started. » → « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61) or from an « Action suivante » (FR-66), stops a CLI session (FR-64), archives, keeps a note and flags; it never sends a prompt to a session already started. »
- session ~ BR-01 — « … it never writes to any of them, and its own data (archives, notes, session links, stops) lives apart. … » → « … it never writes to any of them, and its own data (archives, notes, session links, stops) lives apart; it acts on a session only to start a new one (BR-24) or to stop a CLI one (BR-26). … »
- session ~ BR-24 — « Selo Ops starts a session only on « Lancer » of the launch recap (`sessions-live` FR-61) while … » → « Selo Ops starts a session only on « Lancer » of the launch recap (`sessions-live` FR-61) or of an « Action suivante »'s confirmation (`sessions-live` FR-66) while … »

## Business decisions
- Where « Lancer » shows → the row's icon (a click opens the confirmation, hovering still copies), the card, and every step the detail lists (the person picks the step; a phone has no hover)
- What the confirmation asks → the command, the folder and the permission mode FR-61 remembers, no switch (one tap from the phone, yet auto mode never starts unseen)
- Which folder → the checkout, base or worktree, holding the session's folder (selo resumes from that checkout's files; a worktree's `Next:` line carries its own ` --worktree`)
- The session it comes from → left as it is, its « Action suivante » kept; the confirmation and the disabled button guard a second start (no record per step to keep; the new session lists within seconds)
- CLI mode off → copy as today, no « Lancer » and no hint (the request); a closed session still starts its next step, an archived one never (FR-26)

### Decided during build
- While the projects load, or for a folder in no project → « Lancer » starts nothing and the confirmation shows why above it (« Recherche du dossier… » in the folder row, then the error), « Annuler » and Échap still close it (FR-66 keeps the confirmation open with the error)

## Technical defaults
- API → unchanged: the existing project launch route (folder, command, title, auto mode) serves both starts, one code path; its launcher stays tested through `Spawn` and `createDemoLauncher`, never a real `claude`
- Project and folder → resolved in the web from the projects query, the deepest checkout root holding the session's folder as `projectOfFolder` finds it (a session's `projectId` is its repository, not the project id); that query enabled while a confirmation is open
- Remote Control name → the step's summary, else the command
- Mode auto → the browser's launch prefs of FR-61, read, never changed by the confirmation
- Confirmation → the shared `ConfirmDialog`, one per page whichever of list, card or detail opens it; the « Nouvelle session » launch mutation, toast and failure messages (FR-62 codes) reused
- Delta beyond the request → `session` BR-24 changes too: it allowed a start from the launch recap alone

### Decided during build
- « Lancer » colour → `ConfirmDialog` takes `confirmVariant` (default `danger`), « Lancer » `primary` as in the FR-61 recap (rose is kept for what waits on the person)
- Two `ConfirmDialog`s on one page → its title id from `useId`, not a fixed id
- « Lancer » beside « Copier » → `CommandBox` takes a generic `children` slot after « Copier », and wraps its buttons under the command when narrow (360 px)
- Shared launch code → `LaunchRequest` and the FR-62 error map (`launchErrorKey`) move to `newSession.ts`, used by the recap and the confirmation
- What the confirmation starts → folder, step and prefs taken when it opens, so the 5 s refresh never swaps the command under the person's finger
- A failed projects refetch → the projects read before still name the checkout; their error shows only when none were read

## Stages
1. web — `feat(next-start): web — « Action suivante » starts the command in a new CLI session`

## Tests
- web: Vitest on the pure helper: the checkout of a session's folder (base, worktree, subfolder, none) and the launch body (title the summary else the command, auto mode from the prefs)
- api: none, the route and the launcher are unchanged
- browser: demo (its launcher starts no `claude`), « Lancer les sessions en CLI » turned on in Réglages: row click → confirmation → « Lancer » → toast; « Lancer » on a detail step and on a card; a closed session; then CLI off: the click copies, no « Lancer »; at 1280, 640 and 360 px

## Progress
- [x] Stage 1 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
