# Ideas

The person's ideas for this project, not yet specified. Grouped by scope: one `## <scope>` section per component, feature or `app`, a new scope's section added at the bottom; in a section, new items appended at the bottom, no priorities or metadata. Format: `- {YYYY-MM-DD} — **<Short title>:** <The idea in a sentence or two, as the person put it>.`

## sessions-live

- 2026-12-22 — **One project at a time in Live:** A bar of tabs at the top of Live: « Tous » (today's view), then one tab per project with a badge counting its sessions « à traiter »; a click shows that project alone. A project unchecked in « Projets » has no tab.
- 2026-12-22 — **Leaner session header:** Two lines: the state, the title and the actions useful right now (« Arrêter » or « Reprendre », « Archiver », « ⋯ »), then the project, the branch and the context; everything else goes in a detail that unfolds or in « ⋯ ». Mockup first.
- 2026-12-22 — **Stop the turn, send now:** A stop button near the reply field cuts the turn in progress without stopping the session, which then waits for the next message (« Arrêter » stops the whole session today). « Envoyer maintenant » is offered as the message is typed, beside « Mettre en attente », in one click instead of only on a message already queued.
- 2026-12-22 — **New session from the dev agent's right click:** The context menu of a dev agent's row or card gets the existing « Ajouter une sous-session »: « Nouvelle session » opens with the project and the dev agent already chosen, and the agent follows the session as its child.
- 2026-12-22 — **Total working time in Live:** Each session shows on its row, its card and its detail the total time Claude worked, the sum of its turns without the person's reply times nor the pauses, counting live during a turn.

## settings

- 2026-12-22 — **Agents' verbosity:** Set how verbose the agents are from Selo Ops: one choice in « Réglages », written as Claude Code's `outputStyle`, that each project can override or leave on « Hérité ».
- 2026-12-22 — **Commit message style per project:** A « Message de commit » setting per project with three levels: « Sujet seul », « Court » (the subject and one or two lines) or « Détaillé » (today's). The `Spec:` line stays where the project wants one.
- 2026-12-22 — **Effort per task:** Set the effort globally per task, as the models are per role (planning on high, and so on), and for one command with an `--effort` option, as `--model` does.

## selo plugins

- 2026-12-22 — **Guided final review instead of « Dev pas à pas »:** Replace the current mode (a plan validated, then one file written and validated per turn) with a step-by-step review at the end: the session develops and tests alone, with no plan to validate, then the person goes through the code file by file before the commit (validate, edit, comment).
- 2026-12-22 — **Automatic plugin publication:** A landing that touches a selo plugin updates the installed plugin by itself (the version bump is automatic already). For the projects « En retard », a « Mettre à jour » button, for one project or all, runs `/selo-flow:setup update` in a session, its commit left to the person's yes.
