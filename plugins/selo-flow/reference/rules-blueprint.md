# Rules: blueprints

Read with `rules.md` when a blueprint is written, built, reviewed or merged.

## Blueprints

A blueprint (`templates/planning/blueprint.md`) is one screen: the spec delta, the decisions, the stages (their commit subjects, the files to open), the tests, the Progress. `/selo-flow:blueprint` writes it and commits it on the person's one yes; the page and domain specs are untouched until the merge. No pseudo-code, no signature: the implementer reads the code it is about to change.

**A stage says where to start:** under its subject, one line, `Open: {the files to open first}. Follow: {the file whose pattern it copies}.` The planner has just read them; without that line each stage's agent searches for them again. Paths only, six at most, never what to write in them; a stage whose « Where » moved meanwhile follows the code.

**The handover.** Each stage but the last leaves the next one, in its commit, a `## Handover` section at the end of the blueprint, ten lines at most, replacing the one it found: what it learned that the next stage would search for (a helper to reuse, a pattern, a trap, a command that works), never what git or the blueprint already says. Nothing to say: the section is removed.

**The Spec delta**, one line per change, `{slug}` being the page or domain file:

```
- {slug} + FR-NN — {the new requirement}
- {slug} ~ FR-NN — « {before} » → « {after} »
- {slug} - FR-NN — « {before} »
- {slug} + Non-goal: « {text} »
- {slug} - Non-goal: « {text} »
```

`BR`, `US` and `Q` take the same forms. A `+` id is provisional: the next free id of the file when the blueprint is written (`spec-check`'s `next` already counts every worktree and every open blueprint). A `~` or `-` line stores the text it replaces (the "before"); `…` may shorten it, each piece between `…` being quoted exactly. A page that does not exist yet is named in the header's `Pages:` (`` `todo-detail` (new, `Route: /todos/:id`) ``); a new domain sheet in `Domain:`.

**Decisions taken during the build** go under a `### Decided during build` heading at the end of Business decisions or of Technical defaults, `- {question} → {answer} ({reason})`: the person tells at a glance what they approved and what the build chose. A decision that refines or contradicts an FR or a BR also adds its `~` line to the Spec delta, with the "before" text: otherwise the merged spec contradicts the code.

**Lifecycle.** Committed with its delta (`docs({name}): blueprint — {summary}`). `build` runs the stages, one commit each with `Spec: pending (…)`, ticks Progress, then reviews, then merges the delta (with ` --single-commit`, nothing is committed until the merge: `rules-single-commit.md`):

1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs --merge {blueprint}` reads the delta against the current specs and prints, for each line, its final id and its status: `ok`, `conflict` (the spec's current text no longer holds the stored "before") or `missing` (the id is gone). It writes nothing.
2. A `conflict` or a `missing` line stops the merge and asks the person (in autonomous mode: the step stops, the stage commits stay).
3. Otherwise the session applies each line to its file (an FR placed under its zone; a new page from the page template), rewrites in the blueprint every provisional id that changed (the delta and every mention), applying the printed `renames` in their order, removes a `## Handover` left, ticks `Spec merged`, and commits the specs and the blueprint alone (with ` --single-commit`, with the whole work instead): `docs({name}): spec merged`, body the `specLine` the script printed (`Spec: todo-detail +FR-01 … · home +FR-18 · todo ~BR-03`), checked first with `spec-check {slug} --cite`.

A blueprint is never edited after `Spec merged`; a new iteration is a new blueprint. A file of `blueprints/` with a `Legacy:` line under its title is a 1.0 plan moved by `/selo-flow:setup update`: history, never built, revised or listed as open.
