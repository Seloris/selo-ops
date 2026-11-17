# Session name

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live ~ FR-61 — « and remembered in the browser as FR-49; « Retour » goes back to the form as it was, » → « and remembered in the browser as FR-49, then « Nom (facultatif) », a field empty at each window, with a count « 0 / 80 » and no more than 80 characters typed, whose text becomes the session's name (`session` BR-37), Entrée in it doing as « Lancer »; « Retour » goes back to the form as it was, the name kept, »
- session ~ BR-37 — « A session holds at most one name, the one the person gives it or the one Selo Ops gives the bug monitor (`bug-monitor` BR-01), » → « A session holds at most one name, the one the person gives it, at its launch (`sessions-live` FR-61; kept once Claude Code names the session's id, BR-24, a launch whose id it does not name starting unnamed) or later (`sessions-live` FR-87), or the one Selo Ops gives the bug monitor (`bug-monitor` BR-01), »

## Business decisions
- Where is the name chosen? → In the launch recap, beside « Mode auto » (one field for « Simple », « Avancé » and « Orchestrer », since every start goes through the recap; the name is a launch option, not part of the command).
- Required? → No: empty starts the session unnamed, as today, its request as its title (`session` BR-10).
- Remembered from one window to the next? → No, empty at each window (a name belongs to one session).
- A launch whose session id Claude Code does not name? → It starts unnamed, with no warning; the person renames it once listed (FR-87) (the parent link and the orchestrator record follow the same rule; a name kept with no id to key it would need a new store).
- Remote Control name? → Unchanged, « {projet} · {demande} » (`session` BR-37 keeps the name out of Claude Code).

## Technical defaults
- The name travels as an optional field of the existing launch request, validated as the rename's body (trimmed, 80 characters at most, empty meaning no name); the launch's title, which feeds the Remote Control name, is untouched.
- Written by the launch service to the session names store, right after the launch returns a session id, as the bug monitor's name; a failed save is logged, never fails the launch (the session runs unnamed). Not through the rename route, which needs the session listed.
- The recap's name lives in the window's state beside « Mode auto », so « Retour » and back keeps it.
- An orchestrator's launches of its children (same route) may pass a name too; nothing is added to its instructions.

### Decided during build
- What does the recap's count count? → The name's trimmed length, as the rename's (FR-87) (one rule for both fields, and what is saved).
- Where does the 80-character cap live in the front? → One `NAME_MAX` of `newSession.ts`, read by the recap and the rename dialog (review: two copies would drift).
- Entrée during an input method's composition? → Ignored; only a plain Entrée launches (review: an IME's Entrée would launch by mistake).

## Stages
1. api — `feat(session-name): api — a session launched with the name the person gives it`
2. web — `feat(session-name): web — « Nom » in the launch recap of « Nouvelle session »`

## Tests
- api: launch route: a name is saved and the sessions list shows it as the launched session's name; an empty or blank name saves none; 81 characters is a 400; a launch with no session id saves none and still returns 201; a failing name save still returns 201; the Remote Control name stays « {projet} · {demande} ».
- web: the recap's field: its count, its 80-character cap, the name sent trimmed with the launch, none sent when empty, kept across « Retour ».
- browser: open « Nouvelle session », write a request, name it in the recap, « Lancer »: the new session shows the name as its title (FR-86); an empty name launches as today; at 1280 px and below 640 px (the recap's foot above the keyboard).

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
