minor: the reflection, after a work landed with a blocking point

Selo Ops' ticket #259 makes the loop improve itself (its blueprint `2026-12-14-reflection.md`): selo's earlier retro was only ever proposed, so never run.

- **`/selo-flow:reflect {work} {blocking points}`**, a new skill Selo Ops sends to the work's own session once it landed, only after a blocking point: the branch reset to its target (`git reset --keep`, so the retro commit holds only the sheet and the notes), an After Action Review sheet `.planning/retros/{YYYY-MM-DD}-{work}.md` (meant, happened, why they differ, keep, improve; each lesson its evidence, destination and status), committed as `docs(retro): {work}` (`Spec: none (retro)`), squashed and registered with `landing.mjs add --review "none — …"`.
- **Per `SELO_REFLECTION`**: `notes` writes the memory, known-failing-test and debt notes alone, `propose` proposes them too, `off` runs none; a `CLAUDE.md`, a rule, a setting or a skill is always proposed.
- **The reflection block**, a fenced ```` ```reflection ```` JSON object (`work`, `retro`, `commit`, `blockers`, `done`, `proposals` with `scope` `project` or `plugin` and its `change`), read by Selo Ops; `rules.test.mjs` pins its keys.
- `.planning/retros/` joins the planning tree (`rules.md`, `templates/rules/planning.md`).

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version {version}.
