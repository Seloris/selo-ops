# Dev agent

What holds for a project's dev agent, the one orchestrator Selo Ops keeps per project for all its developments. It is started from the project's block in Sessions live (`sessions-live` FR-101) and shows there as a session.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Agent dev` | `devAgent` | The one orchestrator session Selo Ops keeps for good for a project, the person's interlocutor for all its developments. |

## Business rules

- **BR-01** — A project's dev agent is an orchestrator (`session` BR-39 to BR-42) Selo Ops starts in the project's checkout (`project` BR-01), in Claude Code's auto mode, its instructions (BR-03) as its first prompt, named « dev » (`session` BR-37), at most one per project, recorded in Selo Ops' own data and kept for good as the bug monitor is (`bug-monitor` BR-01): Selo Ops never stops, archives, clears nor replaces it on its own, so that the person has one interlocutor for all the developments of that project.
- **BR-02** — Selo Ops starts it only on the person's « Agent dev » of its project (`sessions-live` FR-101), while « Lancer les sessions en CLI » is on (`settings` BR-05) and none is recorded for that project, a recorded one being opened instead; it records it only when the launch returns both its session id and its background job's id, as for the bug monitor, the « Agent dev » failing otherwise, since a session with no job id is not listed before the export sees it and would be forgotten as missing; it forgets it, the next « Agent dev » starting a new one, only once the person archived it or once it is missing from the export two reads in a row with no successor (BR-05).
- **BR-03** — Its instructions are the orchestrator instructions (`session` BR-39) and three rules: each new subject starts as `/selo-flow:pilot {work} --worktree --autonomous`, with `--fastlane` for a fix or a change on one page that adds no page, entity nor business rule, `--blueprint` for a new page, a new entity or a change across several pages, neither otherwise (pilot picks), `--no-browser` when no front component is touched, the work stated with its decisions so that the child's grill has nothing open; when a child ends with its work committed on its worktree's branch and not merged (its « Job done » footer says « not merged », or it stops on its landing question), it never answers that question, since a session in a worktree cannot run git on the project's checkout, but starts one landing child through Selo Ops' launch (`session` BR-38) in the project's checkout, without `--worktree`, in auto mode, whose request asks to land that branch on the base branch as one squashed commit following selo's rules, that request being the landing's yes (the files the branch changed checked clean in the checkout first, the squash message taken from the branch's commits and its blueprint, `refs/heads/{base}` when the base branch's name is ambiguous) and to stop and report on a conflict or a dirty file, never forcing, then tells the person, unless the person asked to see that work before it lands, a conflict or a dirty file being reported to the person, never forced nor resolved by it; it never does project work itself.
- **BR-04** — Its events (`session` BR-41) are kept and sent as an orchestrator's (`session` BR-42), but kept while it is closed and sent as soon as it can be resumed, open or closed in Claude Code, as the bug monitor's are (`bug-monitor` BR-04); that prompt ends with a short restatement of its role and of BR-03's rules, within its 20 000 characters, so that a dev agent whose context was compacted still follows them.
- **BR-05** — A `/clear` in it is followed as in the bug monitor (`bug-monitor` BR-10, BR-11): the successor becomes the project's dev agent with its name, its pin, its « Me notifier » switch, its children and its events not sent yet, the predecessor staying a closed session that is no longer the dev agent.

## Non-goals

- A dev agent that does project work itself, several per project, or one started without the person's « Agent dev ».
