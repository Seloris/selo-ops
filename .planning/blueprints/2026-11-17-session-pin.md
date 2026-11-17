# Session pin

Pages: `sessions-live` · Domain: `app`, `desktop`, `session` · Components: `web`

## Spec delta
- sessions-live ~ FR-42 — « « Marquer comme importante », an icon button on every session (row, card and detail), flags the session: its flag fills and turns yellow on a yellow pill, the button then reading « Retirer le marqueur important »; a flag neither groups, sorts nor filters. A flagged session offers, in its card and its detail, a « Me notifier à la fin du tour et du job » switch, off by default (app FR-07); removing the flag turns it off. The flags and the switches are kept by Selo Ops, the same on every device. » → « « Épingler », an icon button on every session (row, card and detail), pins the session: its pin fills and turns yellow on a yellow pill, the button then reading « Désépingler »; a pinned session comes first (FR-09) and is neither grouped nor filtered apart. A pinned session offers, in its card and its detail, a « Me notifier à la fin du tour et du job » switch, off by default (app FR-07); unpinning turns it off. The pins and the switches are kept by Selo Ops, the same on every device. »
- sessions-live ~ FR-09 — « Sessions sort by state (`session` BR-02), then the most recently updated first; by project, the project holding the most urgent session comes first. » → « Pinned sessions (FR-42) come first, then the others; each part sorts by state (`session` BR-02), then the most recently updated first; a parent counts as pinned when it or one of its children not archived is (FR-91); grouped by state, the pinned sessions come first within their state's group; by project, they come first within their project, and a project holding one comes before the others, then the project holding the most urgent session comes first. »
- sessions-live ~ FR-11 — « … The « Action suivante » (when the session has one, FR-21), « Marquer comme importante » (FR-42), « Note » … » → « … The « Action suivante » (when the session has one, FR-21), « Épingler » (FR-42), « Note » … »
- sessions-live ~ FR-13 — « … the « Me notifier » switch of a flagged session (FR-42), and the « Ouvrir », « Action suivante », « Note », « Marquer comme importante », « Arrêter » … » → « … the « Me notifier » switch of a pinned session (FR-42), and the « Ouvrir », « Action suivante », « Note », « Épingler », « Arrêter » … »
- sessions-live ~ FR-19 — « … « Arrêter » (FR-64), the flag (FR-42) and, at its right end … » → « … « Arrêter » (FR-64), the pin (FR-42) and, at its right end … »
- sessions-live ~ FR-22 — « … on a flagged session (FR-42), whatever its state, a confirmation saying it is marked as important comes first; … » → « … on a pinned session (FR-42), whatever its state, a confirmation saying it is pinned comes first; … »
- sessions-live ~ FR-65 — « … when FR-22 asks one for its note or its flag, … » → « … when FR-22 asks one for its note or its pin, … »
- sessions-live ~ FR-79 — « … counting those stopped first, those marked as important, those not finished … » → « … counting those stopped first, those pinned, those not finished … »
- sessions-live ~ FR-82 — « … the small icons of a note and of a flag beside the age when the session has them; … » → « … the small icons of a note and of a pin beside the age when the session has them; … »
- sessions-live - Non-goal: « Acting on a session: … archives, keeps a note, a name and flags; … »
- sessions-live + Non-goal: « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61) or from an « Action suivante » (FR-66), stops a CLI session (FR-64), replies to a CLI session whose turn ended (FR-71) or launches an « Action suivante » in it (FR-66), answers the question or the permission a session's hook waits on (FR-75), archives, keeps a note, a name and pins; it never sends a prompt to a session that works or waits, never answers a wait no hook holds (phone mode off, deadline passed), and never replies to a session open in the desktop app or a terminal, which the Claude app or Remote Control answers. »
- app ~ FR-07 — « … a flagged session with its « Me notifier » switch on (`sessions-live` FR-42) … » → « … a pinned session with its « Me notifier » switch on (`sessions-live` FR-42) … »
- desktop ~ FR-06 — « … or a flagged session with « Me notifier » on (`app` FR-05, FR-07) … » → « … or a pinned session with « Me notifier » on (`app` FR-05, FR-07) … »
- session ~ BR-01 — « … the « Action suivante » launched, stops, flags, notification choices, … » → « … the « Action suivante » launched, stops, pins, notification choices, … »

## Business decisions
- Does the pin keep the flag's notification role? → Yes: the pin replaces the flag in place, its « Me notifier » switch and the notifications unchanged (the request swaps the marker; dropping the switch would silently stop notifications people rely on).
- Where does a pinned session go? → First in its list; grouped by state, first within its state's group; by project, first within its project, and that project first (« tout en haut » without breaking the state groups, which name a state).
- A pinned child, or several pinned sessions? → A tree counts as pinned when its root or a child not archived is (as FR-91 ranks trees); among pinned ones, the usual order (state, then recency).
- Labels → « Épingler » / « Désépingler », a pin icon with the flag's yellow pill, « Épinglée » on the compact mark, « Elle est épinglée. » and « {N} sont épinglées. » in the archive confirmations.

### Decided during build
- A pinned child among its siblings? → It keeps its place under its parent, by state then recency (FR-91); only its tree comes first (the delta pins trees, and a parent's children read in urgency order).

## Technical defaults
- Storage and contract → unchanged: the pins are the notify choice's `flagged` ids, so existing flags become pins with no migration and no api stage; the web's data identifiers (`flagged`, `isFlagged`) stay, the UI component and icon take the pin's name.
- Sorting → the pinned ids passed into the pure session view functions (list, groups, closed list); the archived list keeps its archive order.

### Decided during build
- The pin's icon → a push pin drawn in `icons.tsx` (`PinIcon`), filled once pinned; `FlagControls.tsx` renamed `PinControls.tsx` (`PinButton`); the `flag` tone of IconButton, the `--flag` token and `.cflag` keep their names (colour names, no behaviour).
- The pinned ids → built in the page from `useSessionFlags().isFlagged` over the sessions, no change to the hook's interface (the smallest change).

## Stages
1. web — `feat(session-pin): web — the pin replaces the flag and brings the session to the top`

## Tests
- web: session view: a pinned tree first with no grouping, first within its state group, first within its project and its project first; a pinned child pulls its tree up, an archived pinned child does not; the archive confirmations name the pin.
- browser: Sessions live on the demo: pin a session low in the list, it moves to the top (list and cards, grouped by project and by state); the « Me notifier » switch shows on it; unpinning puts it back; at 1280 px and 390 px.

## Progress
- [x] Stage 1 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
