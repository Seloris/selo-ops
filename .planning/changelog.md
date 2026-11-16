# Changelog

What changed in the application, for someone who reads no spec. One entry per piece of work that reaches the base branch, written by the work's last commit; never edited afterwards. Newest day first, newest entry first under its day. Format: `- {Added|Changed|Fixed} — {one or two sentences from the user's side: what they can now see or do}.`, then ` ([blueprint](blueprints/{file}))` for a blueprint's work.

## 2026-11-16

- Added — Selo Ops can now be opened from your phone through a private VPN (Tailscale), once you list the machine's VPN name in `SELO_OPS_ALLOWED_HOSTS` (see `docs/phone-access.md`); any other address, and any change sent from a foreign web page, is refused.
- Fixed — A session started from Selo Ops is tied to its real Claude Code session from its launch, so its « CLI » tag and « Arrêter » no longer depend on Selo Ops seeing it run first.

## 2026-10-28

- Changed — A folder with no selo planning (no manifest, no spec, no blueprint) that a session happens to open no longer appears on the « Projets » page, nor in its count or in the « Nouvelle session » project list: its sessions still show on « Live » under its folder's name.
- Added — A session started from Selo Ops, or any Claude Code background session, now shows a small « CLI » tag (« App » for one the desktop app started), opens in the Claude app through Remote Control with « Ouvrir », and can be stopped with « Arrêter »: Claude Code stops it, it reads « Arrêtée depuis Selo Ops » until its next turn, and « Archiver » on such a session stops it first (« Arrêter et archiver ? »). ([blueprint](blueprints/2026-10-28-cli-sessions.md))
- Added — « Nouvelle session » now starts the session for you: once « Lancer les sessions en CLI » is on in « Réglages », « Lancer la session » shows a recap (the project, the folder, the command, a « Mode auto » switch) and starts a Claude Code session in the background with Remote Control on, to follow here or in the Claude apps; while the mode is off, the « Nouvelle session » buttons stay disabled with a hint. ([blueprint](blueprints/2026-10-28-cli-launch.md))
- Changed — The header now shows the Selo Ops logo, the app's icon beside a « SELO OPS » wordmark with « OPS » in the accent colour, in both themes.
- Fixed — The pulsing dot of a session « En cours » now pulses in steps, so an open Selo Ops tab no longer keeps the graphics card busy.
- Fixed — A session whose work a background subagent carries on no longer shows « Tour terminé » after each short exchange you have with it: it stays « En cours » until that subagent finishes.
- Fixed — A session whose turn ended while selo's end-of-turn hook failed to record it no longer stays « En cours » for ever: it shows « Tour terminé » as soon as Claude Code goes idle, and its detail stops counting time there.
- Added — A « Stats » tab shows the tokens your sessions and questions consumed over 7, 30 or 90 days or all time, for every project or one: tiles, a chart per day (per week beyond 90 days) stacked by kind, the split per project, per model and per type of work, and the 10 sessions that consumed the most, each opening its detail on Live. ([blueprint](blueprints/2026-10-28-usage-stats.md))
- Added — On a project, « Demander à Claude » in the « Specs » section asks one question about all the specs at once; every answer now shows the tokens it consumed, each kind on hover; « Résume » is gone, « Explique-moi vite » stays. ([blueprint](blueprints/2026-10-28-ask-claude-specs.md))
- Added — A project's « Blueprints » list is grouped by period (« Cette semaine », « La semaine dernière », the rest of the month, then one folded group per earlier month), and can be filtered by a search on the title and by chips of the pages and domain sheets each blueprint touches; the filters stay in the address.
- Changed — A project's view now counts its closed blueprints (« Terminé » or « Legacy ») out of all in its first tile, « Blueprints fermés », instead of the open ones.

## 2026-10-27

- Added — The projects page can ask Claude about a blueprint, a spec or the whole project: a « Questions » tab on a blueprint's or a sheet's panel offers « Explique-moi vite », « Résume » or a free question, and « Demander à Claude » asks about the whole project; Claude only reads the project, answers in French within a few minutes, and the answers stay until deleted. ([blueprint](blueprints/2026-10-27-ask-claude.md))
- Changed — The « WIP » notice of the « Nouvelle session » window is now amber, so it stands out.
- Added — The « Fichiers modifiés » window has a « Plein écran » button beside « Fermer »: the window then fills the whole screen, explorer and diff side by side over its full width, to read as much code as possible; Échap or the button gives it back.
- Added — The « Nouvelle session » window shows a « WIP » notice under its top line: the window is to be reworked.
- Fixed — The header shows the installed selo plugins again, under their new names « selo-flow » and « selo-feed », and every command copied from the help, « Nouvelle session » and a session's next step reads `/selo-flow:…`. ([blueprint](blueprints/2026-10-27-plugin-rename.md))
- Fixed — A session's « Action suivante » no longer lists the same next step twice when its resume prompt and its done footer give two commands for the same blueprint (build, then pilot): the footer's line shows once, with its summary, and the list, the cards and the detail copy that same command.
- Changed — A session's history, now « Déroulé de la session », shows every prompt of the session, not only the last one: each earlier prompt is a folded line with its time, its request and its duration, opening on its own chapters and subagents; the current prompt's chapters follow, as before.
- Added — A zen mode on Sessions live, by its button at the end of the settings bar or the Z key: the headers and the settings bar give way to a thin strip with the counts, the settings in force as pills you can remove with « × », the refresh time, « Nouvelle session » and the way out; it stays on until you leave it.
- Added — A project's view now shows its changelog as a timeline: one node per day, newest first, each change tagged « Ajout », « Modification » or « Correction » in its own colour, with a link that opens its blueprint beside the page.
- Changed — A mockup validated and committed in a worktree now stays under « Reprendre » in « Nouvelle session » until its worktree lands on the base branch; the help explains `--worktree`, under the lane picked and in each skill's options. ([blueprint](blueprints/2026-10-27-worktree-option.md))
- Changed — A session's « Déroulé du tour » now reads as chapters, oldest first: one bordered block per step in its lane's colour, with its duration and the time spent waiting on you; only the chapter in progress is unfolded, a click opens a past one on its passages and subagents, and the folded heading gives the path of the lanes (« pilot › blueprint › build · Étape 1 »).
- Fixed — In the files window's explorer, the selected file now reads as a softly tinted row, instead of a thin bar that curved into a crescent on its left edge.
- Changed — A session's « Fichiers modifiés » now shows each file's status and lines added and removed, and opens the files in a window of their own, like an editor: an explorer with a filter on the left, tabs and the diff on the right, its lines numbered, unified or side by side, with a bar to jump between its commits.
- Changed — In a session's « Déroulé du tour », the same step repeated in a row now reads as one line, with a pip per pass and its total time; a chevron unfolds the passes, and the subagents sit indented under the step they started in.
- Added — In the sessions list, a session working in a worktree shows a small fir tree; hovering or tapping it gives the worktree's name, its branch and its folder, and the search also finds a session by its worktree's name.
