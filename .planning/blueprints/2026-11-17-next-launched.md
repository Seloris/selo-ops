# Next action launched

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-89 — An « Action suivante » command Selo Ops launched from the session's current run (FR-66), in this session or in a new one, shows a grey « Déjà lancée » mark, its title saying where and how long ago (« Lancée dans cette session il y a 2 min », « Lancée dans une nouvelle session il y a 2 min »): beside the command in the detail and on the card, as a small check on the row's icon button, whose label then reads « Action suivante déjà lancée »; Selo Ops keeps it, the same on every device, until the session's next run. Launching that command again (the row's click, the card's « Lancer », the launch button's main part, « Dans cette session » or « Dans une nouvelle session ») first asks « Êtes-vous sûr ? », « Cette action suivante a déjà été lancée {dans cette session | dans une nouvelle session} il y a {durée}. », with « Lancer quand même » and « Annuler », so that one click too many never starts the same work twice; nothing launches until « Lancer quand même », and copying the command never asks.
- sessions-live ~ FR-66 — « its main part launches the default choice at once, with no confirmation, and reads » → « its main part launches the default choice at once, with no confirmation unless it was already launched (FR-89), and reads »
- session ~ BR-01 — « its own data (archives, notes, names, session links, launches, stops, flags, notification choices, » → « its own data (archives, notes, names, session links, launches, the « Action suivante » launched, stops, flags, notification choices, »

## Business decisions
- Where is the mark kept? → By Selo Ops, the same on every device and across a reload (like the notes, names and flags: the two pilots were launched 91 s apart, a reload or another device must not forget it).
- What counts as launched? → A launch or a reply that succeeded, in either place; a failed one marks nothing. « Dans cette session » counts too: once replied, the default turns to « Dans une nouvelle session » until the new run shows.
- How long does it last? → The source session's current run: a reply starts a new run with its own next actions, unmarked; a new session leaves the source run, so its mark stays.
- What does it look like? → A neutral grey mark « Déjà lancée » (violet, amber, rose, blue, green and yellow already mean something, FR-10, FR-42), the place and age in its title.
- The confirmation's words? → « Êtes-vous sûr ? » as asked (the app says « tu » elsewhere: kept as asked), the place and age in its text, « Lancer quand même » as FR-22's « Archiver quand même ».

## Technical defaults
- Storage → its own table, one row per session, run and command, with the place and the time; rows of past runs are left and never read (a few rows a day).
- Recording → by the API in the same request, after the launch or the reply succeeded: the launch body gains an optional source (session id and run id), the reply body an explicit next-action marker (never inferred from the prompt, or a free « Répondre » would be marked); a failure to record is logged and never fails the launch; handoff regenerated.
- Reading → the session list carries the commands launched on its current run, with place and time.
- The 5 s gap → after a launch done, the page marks the command at once (kept locally until the list carries it, or the list refetched), so that a second click within the refresh still asks.
- Confirmation → the page's single entry point for a launch (`onStartNext`) asks through the existing `asked` state and `ConfirmDialog`; no new dialog.
- A launch that timed out (504) is not recorded: it may have started anyway (shortcut: the mark may miss it; record on timeout if it happens).

### Decided during build
- The source of a launch checked against the session list? → No: a source naming a gone session or an old run records a row never read (the page sends what it shows; a check would cost a read of the export for nothing).
- A command launched twice on the same run? → One row, its place and time those of the latest launch (the title then says the latest).
- A local « Dans cette session » mark before the list carries it? → It also withdraws the page's `canReply` on that run, so the default and « Répondre » turn at once, as the API's will (it refuses a second reply on the run).
- A command whose export text carries spaces around it? → Matched trimmed, as the API keeps it (it trims what it launches).
- After an API restart, a run whose « Action suivante » went as its reply? → No other reply offered on it: the kept row blocks it as the in-memory guard did.
- The colour of « Lancer quand même »? → The primary button, not rose: rose is kept for what waits on the person and archiving (web/CLAUDE.md Design).
- Local marks pruned? → Never: a run's are ignored once it changes, a reload drops them, and the list carries them by then (shortcut: they pile up while the page stays open, a few a day).

## Stages
1. api — `feat(next-launched): api — the « Action suivante » launched, kept per run`
2. web — `feat(next-launched): web — « Déjà lancée » mark and « Êtes-vous sûr ? » before a second launch`

## Tests
- api: a launch with a source is recorded, one without records nothing; a reply with the marker is recorded, a free reply is not; a failed launch or reply records nothing; the list carries the command on the same run and drops it on a new run.
- web: Vitest on an already launched command asking first and a new one launching at once, on the mark per command when FR-48 lists several, on the mark kept locally before the list carries it.
- browser (demo): launch a next action, the mark shows in the detail, card and row; a second click asks, « Annuler » launches nothing, « Lancer quand même » launches; the row's check at 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
