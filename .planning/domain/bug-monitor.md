# Bug monitor

What holds for Selo Ops' bug monitor, the one background session that analyses each session entering « Job done » and writes the bug list. It has no page of its own: its switch is in « Réglages » (`app` FR-13) and it shows as a session in Sessions live.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Moniteur de bugs` | `bugMonitor` | The one CLI session Selo Ops keeps for good to analyse the sessions done and note their bugs. |
| `événement` | `BugEvent` | A session of any project, other than the monitor, that entered « Job done » while the monitor is on (BR-03). |
| `liste des bugs` | `bugsDir` | One entry per bug the monitor found, never rewritten by it (BR-06). |

## Business rules

- **BR-01** — The bug monitor is one CLI session (`session` BR-25) Selo Ops starts in its own checkout (the repository the running API comes from), in Claude Code's auto mode, its instructions as its first prompt, named « bug-monitor » (`session` BR-37); Selo Ops records it and keeps it for good: it never stops, archives, clears nor replaces it on its own, its context growing being left to Claude Code (its compaction, the person's `/clear`), so that the person follows one session and talks to it at any time, as to any CLI session.
- **BR-02** — Selo Ops starts the monitor while « Moniteur de bugs » and « Lancer les sessions en CLI » are both on (`settings` BR-05) and none is recorded; switched off, the recorded monitor gets no events and stays as it is, and switched on again it is the same one; Selo Ops forgets it, and starts a new one, only once the person archived it or once it is missing from the export two reads in a row.
- **BR-03** — An event is a session of any project, other than the monitor, whose state enters « Job done » as Selo Ops' watch reads it (`app` FR-15) while « Moniteur de bugs » is on; it holds the session's id, project, folder, request and recap as read then; a state entered while Selo Ops is not running or the switch is off is no event.
- **BR-04** — Selo Ops keeps the monitor's events in its own data, across its restarts, until it sends them as it sends an orchestrator's (`session` BR-42): as soon as the monitor can be resumed (`session` BR-28), open or closed in Claude Code, oldest first, as one prompt through the reply path (`session` BR-29) that restates where the bug list is, cut to its 20 000 characters, the rest left for the next one; a failed resume keeps them for a later try, a stop the person made holds them until the person resumes it, and a new monitor (BR-02) gets those not sent.
- **BR-05** — For each event the monitor reads the session and its conversation through Selo Ops, read-only, and adds one entry to the bug list (BR-06) per bug it finds: a defect the session met and left unfixed, or a failure of selo or Selo Ops while it ran (a wrong state, a hook or export failure, a broken step); a bug the list already holds as « ouvert » or « lancé » is not added again, and a session that went well adds none; the monitor writes nothing but new entries, fixes nothing itself, starts no session but the fixes the person sends it (BR-07), and commits nothing.
- **BR-06** — The bug list holds one entry per bug, never rewritten by the monitor once written: a stable id, its status (« ouvert » when written; « lancé » once the person sends it to the monitor, BR-07; « corrigé » and « écarté » set later by the person), its project (the project of the export, `project` BR-01, where its fix belongs, none when it is none of them), the session it was found in, a title, a description with its evidence, a prompt for `/selo-flow:pilot` that would fix it, and its dates of creation and of last change, so that a screen can list the bugs and launch each fix as a session.
- **BR-07** — On the person's « Envoyer au moniteur » (`bugs` FR-03), for an « ouvert » bug with a project, Selo Ops sets the bug « lancé » with its date of last change and queues a fix request (the bug's id) with the monitor's events, sent in the same prompt as they are (BR-04); on it the monitor reads that bug from the list and starts one child session through Selo Ops' launch, itself named as the parent (`session` BR-38): `/selo-flow:pilot` with the bug's fix prompt, asked to reproduce the bug before fixing it, `--worktree --autonomous`, in auto mode, in the bug's project checkout, so that the fix runs in its own worktree and shows under the monitor in Sessions live.
- **BR-08** — On the person's « Analyser le bug » (`sessions-live` FR-99), for a session of the export other than the monitor, Selo Ops queues an analysis request (the session's id, project, folder, request and recap as read then, and the person's text, none when left empty) with the monitor's events, sent in the same prompt as they are (BR-04), whatever the session's state and as many times as the person sends it; on it the monitor analyses that session as it does an event (BR-05), the person's text as its lead, so that a bug the person saw, in a session not « Job done » or one analysed before, reaches the bug list.

## Non-goals

- A monitor that fixes anything itself, starts a fix the person did not send it, or several monitors.
