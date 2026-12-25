---
description: "web — Design: the tokens of the Dashboard Projet, its tickets and its landings (part of `web/CLAUDE.md` « Design »). Use when changing the files it covers."
paths:
  - "web/src/features/workbench/**/*.{css,tsx}"
  - "web/src/shared/ui/theme/overrides.css"
  - ".planning/mockups/**"
---

# web — Design: Dashboard Projet

State colours: `design.md`. A bare FR is `workbench`'s; every token is in overrides.css.

- **What waits on the person, in `--warn`:** a held ticket's « Attend ta réponse » or « Agent en pause » (FR-42, `ticket` BR-15, BR-25), an orchestrator's children's « attend » on its card (FR-68), a held entry's « Retenu : {raison} » (FR-75). One « En attente » behind another session stays `--text-muted`: nothing waits on the person. A stalled one's « Bloqué » or « Confié, sans session » is `--land-failed`.
- **A landing entry's status** has its own token: `--land-ready`, `--land-landing`, `--land-failed`, `--land-orphan` (the bugs' emerald, sky, coral, slate), `--land-interrupted` the failed one's, `--land-on-base` the orphan's; in its tag, its dot and its selected row's outline, never a state colour.
- **The bugs' status:** `--bug-open` coral, `--bug-launched` sky, `--bug-fixed` emerald, `--bug-dismissed` slate.
- **A ticket's type** (FR-43): `--wi-dev`, `--wi-idea`, `--wi-bug`, on its chip and its card's left edge. The dev agent at work on a card: `--dev-agent`; an orchestrator: `--lane-pilot` (FR-68). The dev launch menu's « Sans worktree »: `--base-checkout` (FR-53).
- **A recette** (FR-31): its dot neutral, a check's verdict in `--qa-passed`, `--qa-failed`, `--qa-blocked`, in its tag and at its card's edge.
- **A work's steps** (FR-48, sessions-live FR-215, `session` BR-91): the current one `--working`, the steps done a `--done` dot, « Mergé » reached `--done`, those to come neutral. While a review waits on the person, the current step is `--warn`, with « Review attendue » or « Plan à relire » in amber (FR-76, `project` BR-20); a « Review » nothing holds keeps `--working`. « {n}e passage » neutral. In a session's head, « Bloqué » is `--land-failed`, also the dot a folded « Merge en échec » leaves on « Plus d'infos » and that link once unfolded (sessions-live FR-235).
- **A due date** (FR-62, `ticket` BR-21): « En retard » `--danger`, today's `--warn` (also the « En retard » filter's outline), any other day neutral; nowhere else on the board.
- **« File de test »** (FR-77 to FR-83): the branch taken in the tone of what it waits for, on its block's tint, edge and tag, its line's dot alike:
  - `--warn` while the person's word is awaited (« En test », « À retester », an agent waiting or stopped), `--working` while an agent works, `--land-landing` while it merges, `--land-failed` once its merge failed;
  - `--text-muted` while the branch waits for the app's instance or lent it (FR-78), nothing being asked of the person; « L'app n'a pas redémarré » and a hand-over's refusal in `--warn` (FR-85);
  - a migration's warning, « Base à remettre en ordre » and « Migration jamais essayée » in `--warn`; the checkout's chip in `--base-checkout`;
  - on a card, « En test » `--warn`, « À tester · {n}e » and « Sans test » `--text-muted`, « Migration » neutral.
