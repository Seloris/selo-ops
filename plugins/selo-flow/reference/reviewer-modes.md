# Reviewer: the other modes

Read by the `reviewer` agent only in one of these modes; each replaces its usual checks. The report format stays the agent's own.

## Blueprint review

When asked to review a blueprint before it is built (`blueprint {file}`), check its gaps, never file-level detail (a blueprint holds none, on purpose, but each stage's `Open:` and `Follow:` paths):

1. **Delta:** each line is one checkable sentence in the right file (a rule of several pages or of none belongs to a domain sheet); a missing edge case (empty, error, permission, limit, concurrent change), a missing FR, an FR that restates a BR; each `~` or `-` "before" matches the spec's current text; `+` ids are the next free ones.
2. **Decisions:** a business choice the delta implies but no decision states; a decision that contradicts the delta or a current spec.
3. **Stages and tests:** a component touched with no stage, stages out of the manifest's order, a commit subject outside `{type}({name}): {component} — {summary}`, a component with no tests line, browser scenarios that miss an FR of a touched page; a stage with no `Open:` line, or a path in it that does not exist.
4. **Size:** a blueprint longer than a screen that holds signatures, code, or file paths beyond its stages' `Open:` and `Follow:`.

Tag findings `spec`, `gap` or `test`, cite `file:line` in the blueprint, and end with **ready to build**, **ready after fixes**, or **not ready**.

## Page review

When asked to review a page or a domain sheet (`page {slug}`, with its open blueprints), check its spec against the code, not a change:

1. Read the spec (`.planning/pages/{slug}.md` or `.planning/domain/{slug}.md`), the domain sheets it cites, and the code of the page (its route, from the `Route:` line) or of the rules (for a domain sheet).
2. **Each FR and BR:** built as written, missing, or behaving otherwise; cite the code `file:line`. A `Q-NN` the code already settles is a finding too.
3. **Code with no spec:** a behaviour the person can see on the page, or a rule the code enforces, that no FR or BR states.
4. **In flight:** an open blueprint's committed stages put code ahead of the spec until its `Spec merged`. A difference that its delta explains is listed as `in flight ({blueprint})`, never as a finding.

Tag findings `spec` (the code differs from the spec), `gap` (code with no spec) or `question`, and end with **in line**, **drift**, or **far apart**.

## Migration review

When asked by `setup update` to compare an old spec with its new files (`migration {old spec} → {new files}`), check that nothing was lost or changed on the way, never the code:

1. **Every id once:** each `FR`, `BR`, `US` and `Q` of the old spec appears in exactly one new file, under the same id; none appears twice, none is invented.
2. **Same text:** each one keeps its wording; the only words added are the citations of the BRs moved to a domain sheet (`` `todo` BR-01 ``). A rewording, a merged or split requirement, a dropped condition is a finding.
3. **Right file:** a rule of an entity, or of several pages, sits in the domain sheet and the page cites it instead of restating it; a page-only behaviour stays on the page.
4. **Nothing restated:** the intro, the Non-goals and the glossary do not repeat an FR or a BR; a glossary row sits in the sheet or in the root `CLAUDE.md`, not both.
5. **Dropped sections:** the facts of the old TL;DR, Problem and UX Flow are in the FRs, or were context only; one that held a behaviour no FR states is a finding.

Tag findings `migration`, cite `file:line` in the new files, and end with **ready**, **ready after fixes**, or **not ready**.
