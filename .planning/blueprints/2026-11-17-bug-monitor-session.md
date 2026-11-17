# Bug monitor session

Pages: `sessions-live` · Domain: `bug-monitor` · Components: `api`, `web`

## Spec delta
- bug-monitor ~ BR-01 — « … its instructions as its first prompt, named « Moniteur de bugs » (`session` BR-37); … » → « … its instructions as its first prompt, named « bug-monitor » (`session` BR-37); … »
- sessions-live ~ FR-09 — « Pinned sessions (FR-42) come first, then the others; … » → « Pinned sessions (FR-42) come first, the bug monitor's tree before the other pinned ones, then the others; … »
- sessions-live ~ FR-42 — « … The pins and the switches are kept by Selo Ops, the same on every device. » → « … The pins and the switches are kept by Selo Ops, the same on every device. The bug monitor (`bug-monitor` BR-01) is always pinned: in place of the button it shows its pin filled and yellow, not clickable, named « Toujours épinglée », and it has no « Me notifier » switch, nor is it notified as one (app FR-07). »
- sessions-live + FR-98 — The bug monitor's row, compact row and card (FR-11, FR-82, FR-13) stand apart from the other sessions: a bug icon before its request and a stripe at their left edge over a light tint, in the monitor's own colour, which no state, type of work, pin or bug status uses (FR-10, FR-29), so that the person finds it at a glance; a state that tints its row (FR-10) keeps its tint under the stripe.

## Business decisions
- The monitor already launched keeps the name stored at its launch? → No: Selo Ops renames it once to « bug-monitor », only while its name is still exactly « Moniteur de bugs »; a name the person gave or cleared stays (the request renames the session; `session` BR-37 keeps the person's name).
- The other « Moniteur de bugs » labels (the Réglages switch, the Bugs page's messages, the glossary term)? → Unchanged (they name the feature, not the session).
- Where does the monitor go when grouped? → As a pinned session (FR-09's rules), first among the pinned: first in the list, first in its state's group, first in its project, its project first; its children under it (« toujours en haut » without a section of its own above the groups).
- Its pin control? → A fixed filled pin, « Toujours épinglée », no « Désépingler » and no « Me notifier » (it ends a turn on every event: a notification each time would be noise); archiving it still asks the pinned session's confirmation (FR-22), since archiving makes Selo Ops start a new monitor (`bug-monitor` BR-02).
- Its look? → A bug icon before its request and a coloured left stripe on a light tint, in a new colour of its own (every existing colour already means something).

### Decided during build
- A monitor waiting on the person or stopped: whose tint? → The state's tint (FR-10) under the monitor's stripe, added to FR-98's line (a waiting state must still show; the stripe and the icon keep it apart).
- A closed monitor (between two events)? → In « Fermées » like any closed pinned session, first there (FR-06, FR-09: the Business decision "as a pinned session").
- The monitor's colour? → A blue-violet indigo of its own value (`--monitor`): no state, type of work, pin or bug status uses it (violet and fuchsia are types of work, sky a bug status); it neighbours the indigo of a page spec's chip (`--spec-page`, the « Nouvelle session » window) and of the files section's icon (`--hue-files`, the detail), neither shown in the list.
- The compact row's pin mark of the monitor? → The same filled pin, named « Toujours épinglée » on hover.

## Technical defaults
- Contract → a boolean `isBugMonitor` on Session, set from the recorded monitor as `isOrchestrator` is from the orchestrators; stored pins untouched (the monitor is pinned by identity, not in the notify choice's `flagged`).
- Rename → a database migration rewriting the recorded monitor's stored name when it is exactly the old one (the API migrates at its start, desktop included); new launches take the new constant, also restated in the monitor's prompt.
- Push → a session with `isBugMonitor` is skipped by the per-session « Me notifier » rule, so that a switch stored before stays silent.
- Web → one predicate, pinned = stored pin or monitor, feeding the sort, the archive confirmations and the compact mark; the colour is a new `--monitor` token (light and dark values in overrides.css) and its line in web `CLAUDE.md` Design.
- Demo → the seed records a monitor on a session of the demo export, named « bug-monitor », so that the browser test sees it.

### Decided during build
- Where the « pinned » predicate lives → `isPinned` in sessionView.ts, applied by the tree sort itself, so the page passes only the stored pins; `useSessionFlags().isPinned` feeds the archive confirmations and the compact mark.
- The desktop app's notices (app FR-07) → skip the monitor's stored switch too, as the API's push does.
- Which demo session is the monitor? → A new selo-ops CLI session of its own, « Tour terminé », no children (an existing one would change what other demo scenarios show; the demo's two children stay the orchestrator's).

## Stages
1. api — `feat(bug-monitor-session): api — the bug monitor is named « bug-monitor » and flagged on its session`
2. web — `feat(bug-monitor-session): web — the bug monitor is always pinned at the top, in its own colour`

## Tests
- api: `isBugMonitor` true for the recorded monitor only; the migration renames an old-named monitor and keeps a custom name and any other session's name; push skips the monitor's « Me notifier »; the launch names a new monitor « bug-monitor ».
- web: session view: the monitor's tree first, above another pinned one, ungrouped, grouped by state and by project (its project first); its children stay under it; the archive confirmation counts it as pinned.
- browser: Sessions live on the demo: the monitor first with its icon, stripe and fixed pin, no « Me notifier » in its card, in list and cards, grouped by project and by state, in the compact list with a session open; at 1280 px and 390 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
