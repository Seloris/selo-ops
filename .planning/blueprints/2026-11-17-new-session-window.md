# New session window

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live ~ FR-45 — « « Que veux-tu faire ? » takes the request, then « Pendant que l'agent travaille » chooses « Je reste là » (pilot: selo picks the lane and asks its questions) or « Je m'absente » (pilot autonome), the one chosen last (FR-49), « Je reste là » the first time; under a « ou » rule, « Reprendre » lists » → « « Comment ? » chooses among three cards, the one chosen last (FR-49), « Confier à l'agent » the first time: « Confier à l'agent » (pilot autonome: selo picks the lane and goes to the end with no question), « Orchestrer » (FR-90) and, smaller and last, « Je reste là » (pilot: selo picks the lane and asks its questions); then « Que veux-tu faire ? » takes the request, then, under both pilot cards, « Nouveau worktree » (FR-95); under a « ou » rule, under both pilot cards only, « Reprendre » lists »
- sessions-live ~ FR-46 — « for both pilot choices, fastlane and build, « Sans test navigateur »; » → « for both pilot choices, fastlane and build, « Sans test navigateur »; for both pilot choices from a request, « Nouveau worktree » (FR-95); »
- sessions-live ~ FR-90 — « a chip of « Avancé »'s « Faire » after « Confier à l'agent », starts an orchestrator (`session` BR-39): « Une session à qui tu parles seule : elle lance chaque travail en sous-session et range celles finies »; » → « a card of « Simple » (FR-45) and a chip of « Avancé »'s « Faire » after « Confier à l'agent », starts an orchestrator (`session` BR-39): « Une session à qui tu parles seule : elle lance chaque sujet en sous-session, chacun dans son worktree, et range celles finies »; »
- sessions-live ~ FR-47 — « and `— autonomous` last with « Je m'absente » (a blueprint then gives `/selo-flow:pilot {blueprint} — autonomous`); in « Avancé », `/selo-flow:{skill}`, then the request or the blueprint's file, then each file it touches as `@{file}`, then each option's flag (`— mockup {file}`, `— no browser`), » → « `— worktree` with « Nouveau worktree » (FR-95), and `— autonomous` last with « Confier à l'agent » (a blueprint then gives `/selo-flow:pilot {blueprint} — autonomous`), « Orchestrer » reading as FR-90 says; in « Avancé », `/selo-flow:{skill}`, then the request or the blueprint's file, then each file it touches as `@{file}`, then each option's flag (`— mockup {file}`, `— no browser`, `— worktree`), »
- sessions-live ~ FR-49 — « the mode and the « Je reste là » / « Je m'absente » choice chosen last, » → « the mode, the card of « Simple » (FR-45) and « Nouveau worktree » (FR-95) chosen last, »
- sessions-live + FR-95 — « Nouveau worktree », a switch with `— worktree` beside it, on the first time and then as chosen last (FR-49), has selo run the work in a new worktree of its own, named after the request, branched from the base branch and landed on it as one commit on the person's yes, so that several subjects move in parallel without sharing the base checkout; a chosen blueprint, or a mockup only a worktree holds, leaves it out (the session starts where the file is, FR-61).
- sessions-live ~ FR-61 — « the folder the session starts in (for a blueprint or a mockup only a worktree holds, that worktree's, `project` BR-01), the command in full, « En arrière-plan · Remote Control activé », and a « Mode auto » switch with `--permission-mode auto` beside it, off the first time and remembered in the browser as FR-49; » → « the folder the session starts in (for a blueprint or a mockup only a worktree holds, that worktree's, `project` BR-01), followed by « puis un nouveau worktree » with « Nouveau worktree » (FR-95), the command in full, « En arrière-plan · Remote Control activé », and a « Mode auto » switch with `--permission-mode auto` beside it, on the first time, so that an autonomous run is not stopped by each permission, and remembered in the browser as FR-49; »
- session ~ BR-24 — « editing the folder it starts in (never moved to a worktree of its own, » → « editing the folder it starts in (moved to a new worktree only by selo's own `--worktree`, `sessions-live` FR-95, never by Claude Code, »
- session ~ BR-39 — « `/selo-flow:pilot {demande} --autonomous` in auto mode, in the project checkout or worktree the work belongs to; » → « `/selo-flow:pilot {demande} --worktree --autonomous` in auto mode, in the project's checkout, so that each piece of work runs in a new worktree selo names after it and the subjects move in parallel; a follow-up on a subject names that subject's worktree (`--worktree {nom}`), and a piece the person asks to run elsewhere drops the option, in the checkout or worktree they name; »

## Business decisions
- What does « Simple » offer? → Three cards: « Confier à l'agent » (default), « Orchestrer », then « Je reste là », smaller and last (the two main cases first; the interactive pilot stays one click away rather than moving to « Avancé »).
- Is « Nouveau worktree » on by default, and where? → On, remembered; for the pilot choices from a request; never for a chosen blueprint nor a file only a worktree holds (a new worktree from the base branch would miss a worktree's file; a blueprint resumes where it was built).
- Do an orchestrator's children get a worktree? → Always each its own, unless the person tells the orchestrator otherwise for one piece; no switch on « Orchestrer » (parallel subjects are its very use; the orchestrator itself does no work, so needs none).
- « Mode auto » (Claude Code's permissions) by default? → On the first time, still remembered (an autonomous run or an orchestrator stalls on every permission otherwise; its children already run in auto mode). « Action suivante » launches (FR-66) follow it.
- What of the choices browsers already remembered? → Dropped once, so that every window opens on the new defaults; the mode is chosen again at most once.

## Technical defaults
- How is the new worktree made? → The selo option in the command (`— worktree`): selo's pilot creates, names and lands it; the launch contract is unchanged and the launcher keeps Claude Code's isolation off (smallest; the contract files hold other sessions' uncommitted edits).
- The option's form → `— worktree`, the em-dash form the window writes its other options in (selo reads it the same), after `— no browser` and before `— autonomous` (pilot's option order).
- Orchestrator children → the orchestrator instructions' text alone; no launch field.
- Remembered choices → a new storage key, the « Simple » card in place of the stay / leave choice; the old key is ignored.
- Help page → unchanged (its lane chooser is not the window).

### Decided during build
- The orchestrator's `{folder}` and a follow-up's worktree name → `{folder}` is the project's `root`; a follow-up's `--worktree {name}` takes the last segment of that worktree's `root` from GET /v1/projects (selo names a worktree after its folder).
- How does the command tell a worktree's mockup from a base checkout's? → the chosen resume carries whether only a worktree holds its file, set on « Choisir » (the command stays a function of the form alone).
- « Orchestrer » in « Simple » with a blueprint or a mockup chosen → hidden and ignored while that card is on, kept for a pilot card (FR-45: « Reprendre » under the pilot cards only).
- « Nouveau worktree » in « Avancé » → the same remembered switch as in « Simple » (FR-49 keeps one).
- « Je reste là » smaller → a row of its own under the two main cards, tighter padding and icon.

## Stages
1. api — `feat(new-session-window): api — an orchestrator starts each subject in its own worktree`
2. web — `feat(new-session-window): web — the new session window leads with the agent and the orchestrator, in a new worktree`

## Tests
- api: orchestrator instructions — the child command reads `/selo-flow:pilot {work} --worktree --autonomous`, the follow-up and the "elsewhere" rules are stated; the plain launch's command is untouched.
- web: `newSession.test.ts` — Simple « Confier à l'agent » with and without « Nouveau worktree », « Je reste là » with it, a chosen blueprint (no `— worktree`, build when staying), a base checkout's mockup (`— mockup {file} — worktree — autonomous`), a worktree's mockup (no `— worktree`), « Orchestrer » (the request alone); Avancé flag order (`— no browser — worktree — autonomous`); `parsePrefs` defaults (agent card, worktree on, auto mode on) and garbage.
- browser: demo, 1280 px and 375 px — the window opens on Simple, « Confier à l'agent » and « Nouveau worktree » on, the foot's command; « Orchestrer » and « Je reste là » cards; a chosen blueprint drops the switch; Avancé « Confier à l'agent » shows the switch, fastlane does not; the recap reads « puis un nouveau worktree » and « Mode auto » on.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
