# Rules: page and domain specs

Read with `rules.md` when a page or domain spec is written, bootstrapped or changed. The `Spec:` line of the commit is `rules-commits.md`.

## Specs: pages and domains

```
.planning/
  pages/
    home.md                 one per route of a front: what the person sees and can do there
    todo-detail.md
  domain/
    todo.md                 an entity or a policy used by several pages: glossary, BRs
    app.md                  the shell: layout, navigation, sign-in, errors, i18n
  blueprints/
    2026-10-21-due-date.md  a piece of work in flight, or done (never edited after `Spec merged`)
    assets/
  mockups/
    2026-10-21-due-date.html  a static mockup on the front's skin, marked validated, committed by the lane that builds it
  changelog.md              what changed in the app, one entry per work landed
  ideas.md
  technical-debt.md
```

- **A page spec** (`${CLAUDE_PLUGIN_ROOT}/templates/planning/page.md`) is one route of a front. Its slug is a business name chosen at creation (`home`, `todo-detail`); its header carries the route (`Route: /todos/:id`). FRs grouped by zone of the page, in the order the person meets them.
- **Several fronts:** from the second front on, pages go under `pages/{component}/`, and their slug is `{component}/{page}` (`web/home`); a single-front project stays flat.
- **A domain sheet** (`templates/planning/domain.md`) is what holds whatever the page: the entity's glossary, its BRs, its lifecycle. A page spec cites a domain sheet's ids (`` `todo` BR-01 ``), never restates them. A rule with no page (an API-only rule, a job, an email) is an FR of a domain sheet. `app` is the one reserved sheet, for the shell.
- **Which file gets the rule:** the person sees it on one page → that page; it holds on several pages, or on none → the domain sheet. A slug is unique across `pages/` and `domain/`.
- **A page stub** is a page spec with its title, its `Route:` line and the line `Status: to bootstrap`, nothing else: the page's code exists, its spec is not written yet. `/selo-flow:setup` writes the stubs from an existing front's routes (its **Route scan**); the line goes once the page's FRs are written (**A spec written from code**).
- **Ids are per file:** `home FR-14`, `todo BR-06`. `FR`, `BR`, `US`, `Q` are append-only, never renumbered, never reused; a deleted one goes on the file's `Retired:` line. `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs {slug}` checks a file's ids, and the ids it cites in another file (`` `todo` BR-01 ``), and gives the next free ones (`next`: counted over the same sheet in every worktree on disk and the `+` ids of every worktree's open blueprints, so no other scan is needed).

### Writing a spec

- Present tense: how the page or the domain behaves today. No history, no decisions, no status (a page stub's `Status: to bootstrap` aside), no date: git and the blueprints hold them.
- **Each fact once.** FRs and BRs carry the behaviour; the intro sentence and the Non-goals give context and never restate them.
- An `FR-NN` is one sentence a reviewer can check an implementation against, with its reason (`… so that …`) when not obvious. A `BR-NN` is a policy an implementation could silently break.
- A revised FR or BR is rewritten under its id. A dropped one is deleted and its id added to `Retired:`; never strike through. A doubt is a `Q-NN` in an `## Open questions` section, for the person to decide; once settled it is retired and becomes an FR or a BR.
- Never how: endpoints, tables, components, contracts belong to the blueprint's Technical defaults or to the code.
- Edited with targeted `Edit`s, never redrafted. Written in `language.repo`; business terms of the person's language inline in backticks or « ».

### A spec written from code

A page stub gets its spec from the code that exists (its **bootstrap**): `/selo-flow:setup specs`, or the first fastlane or blueprint that touches the page.

- **Observed behaviour only**, never an intention: what the page shows and does today, read from its code and what it calls (the API routes, their validation and rules).
- What looks like a bug, a dead path, or two pages disagreeing becomes a `Q-NN` of that spec, for the person to decide, never an FR: the spec must not turn a current bug into a requirement.
- A rule that holds on several pages, or in the API whatever the page, goes to a domain sheet as a BR (a new sheet named after the entity, or the next free id of an existing one), and the page cites it.
- The page spec follows the template, FRs by zone; the `Status: to bootstrap` line goes; the header gets its `Domain:`.
- Shown to the person and committed alone, before any other change, on their yes: `docs({page}): bootstrap spec` (several pages at once: `docs(app): bootstrap specs`), body `Spec: {page} +FR-01 +FR-02 · {domain} +BR-03`, every id written out (never a range), checked with `spec-check {slug} --cite`. History keeps what was apart from what changes. Exceptions: with ` --single-commit`, written uncommitted and folded into the work's one commit, its ids joining its `Spec:` line (`rules-single-commit.md`); on a worktree's branch, without a question: it is shown at the landing, whose yes covers it; in an autonomous fastlane on `baseBranch`, without a question when the person's `commit` is `auto` (`rules.md`, **Settings**), else its message first among the work's, on the same yes.

### The spec follows the code

Every change of behaviour updates its page or domain spec, never later than the commit that ships it:

- **Fastlane:** the delta in the same commit as the code. A delta that restates the request is applied without a question; a page with no spec file gets one from the template, FRs only for what this change touches; a page stub is bootstrapped first (**A spec written from code**), then gets the delta; a behaviour the person did not ask for is asked once, grouped, before the commit (in autonomous mode: applied and listed first under Business decisions).
- **Blueprint:** a page stub it touches is bootstrapped before the delta is drafted (its `+` ids and "before" texts come from that spec); the delta lives in the blueprint's `## Spec delta` while it is built; `build` merges it into the specs at the end (`rules-blueprint.md`).
- A refactor, a look, a fix restoring the specified behaviour, tooling: no spec change.
