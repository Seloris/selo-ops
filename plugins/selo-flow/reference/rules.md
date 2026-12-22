# Rules shared by every selo skill

Every skill reads this file first, then only the topic files its branch or its options need, as its first line says. Each rule lives in one place; the skills point to it.

| Topic file (`reference/`) | Read when |
|---|---|
| `rules-blueprint.md` | a blueprint is written, built, reviewed or merged |
| `rules-worktree.md` | the branch is not `baseBranch`, or the prompt has ` --worktree` |
| `rules-landing.md` | a worktree's work reaches its landing (sync, squash, register), a session lands a worktree (`pilot land`), or the main checkout is on a branch under test |
| `rules-single-commit.md` | ` --single-commit` or ` --guided-review`, or the person's `SELO_SINGLE_COMMIT=on` |
| `rules-run.md` | the app is started, or a browser test runs |
| `rules-autonomous.md` | the prompt has ` --questions`, or a pilot reads `SELO_QUESTIONS` |
| `rules-guided-review.md` | the prompt has ` --guided-review`: the person reads the code file by file before the commit; or it is `fastlane guided`: the same, after the work |
| `rules-orchestrator.md` | `pilot` runs in autonomous mode: the session is the orchestrator |
| `rules-ops.md` | a turn that talks to the person ends (the footer, `Status:`), a mark is written, a mockup is validated |

## The project

One repository, one application: `selo.yaml` at the root, a `CLAUDE.md` at the root and one per component, and `.planning/`. The session opens at the root (or at a worktree of it: `rules-worktree.md`) with the plugin loaded; every skill works on that project. Paths in prompts and reports start from the root; git runs there; a component's commands run inside its path (`cd {path} && …`, on `baseBranch`; in a worktree, **Writing code**). The plugin's files are read from `${CLAUDE_PLUGIN_ROOT}`.

A component with a `stack` has stack skills in `${CLAUDE_PLUGIN_ROOT}/stacks/{stack}/skills/`: read the one its `CLAUDE.md` names when its step comes. A component with a `skin`: before planning, coding or reviewing its UI, read `reference/ui-design.md`, `skins/README.md`, `skins/recipes.css` and `skins/{skin}/SKIN.md`; its `## Design` section wins.

Useful to two projects or more: the plugin. Specific to one project: its `CLAUDE.md` files, its manifest, its `.claude/skills/`.

**A 1.0 project** (a `factory.yaml` or `selo-flow.yaml` instead of `selo.yaml`, or `.planning/features/*/00_spec.md`): change nothing, give `/selo-flow:setup update`.

**A detached project** (a `.selo/{folder}/selo.yaml`, or a `.selo/selo.yaml`, instead of `selo.yaml`; the manifest's `detached: true`): every selo file lives under its selo home in `.selo/`, `.planning/` aside under `planning: project`, a repository of its own, and nothing of selo enters the project's history: **A detached project**, below, wins over every rule that names a selo file at the root or a commit.

## The manifest

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` from the root and read the JSON: `root` (the checkout), `home` (where selo's files live: the root, or a detached project's `.selo/`), `detached`, `planning` (the folder holding `.planning/`: the home, or the root under `planning: project`), `name`, `baseBranch`, `language`, `models` and `efforts` (**Subagents**), `components` (name, path, kind, stack, skin, layers, commands, handoff, needs, `services` (those it needs), logins, `reloads`; `port` and `demoPort`, the base ports; `url`, `serveUrl` and `demoUrl`, computed for this root's run slot, `slot`: `rules-run.md`), `services`, `fixedPorts`, `changelog` (**The changelog**), `stages` and `warnings` (unknown keys, ignored: tell the person). A component with `missingFile` has no `CLAUDE.md`: send the person to `/selo-flow:setup component {name}`. Never parse `selo.yaml` yourself. A component's `CLAUDE.md` loads when you work under its path; read it yourself when you work for it from elsewhere. A component's instructions are its `file` (a detached project's `.selo/components/{name}.md`, never loaded by path: read it before working on the component).

## Three lanes

| Lane | When | Prompt |
|---|---|---|
| **Fastlane** | A fix, or a change on one page: every component behind it (an api and its front together), its domain sheets, a new or changed FR or BR of that page; no new page or entity, about 300 lines of code or less | `/selo-flow:fastlane {request}` |
| **Blueprint** | A new page, a new entity, a change across several pages, or a change estimated beyond about 300 lines of code | `/selo-flow:blueprint {request}`, then `/selo-flow:build {blueprint}` |
| **Pilot** | selo picks the lane; ` --questions none`: the person leaves | `/selo-flow:pilot {request \| blueprint}`, `/selo-flow:pilot {request} --mockup [{file}]` |

**Arguments.** A word that changes what a command does is a plain word right after it, a subcommand (`/selo-flow:setup update`, `/selo-flow:review blueprint {file}`, `/selo-flow:run web demo`, `/selo-flow:fastlane guided {list file}: {message}`). An option that changes how it does it is `--{name}` at the end of the prompt, after the request (`--questions none`, `--no-browser`, `--mockup {file}`, `--stage 2`, `--guided-review`, `--worktree [{name}]`); a two-word name takes a hyphen. Each skill's `argument-hint` shows its arguments after its name; a new subcommand or option updates it in the same change. ` --step-by-step` is gone, with no alias: a prompt that still carries it stops before any code, says so in one line and gives the same prompt with ` --guided-review` in its place (ignored, it would commit code the person meant to read).

**The size** is an estimate made when the lane is picked: the lines of application code the change writes, its tests, specs and generated files left out. A fastlane never stops on it, except an autonomous one, forced included: its exploration estimating more than about 300 lines or several pages, it stops before any code and `pilot` takes the blueprint lane (`rules-orchestrator.md`, **Fastlane**). A fastlane that meets a new page or entity, or a second page (a fix may span several), stops before its commit and proposes `/selo-flow:blueprint {same request}`; a new business rule of its own page does not stop it: it goes in its spec delta. A free sentence asking to change something is a fastlane.

`/selo-flow:pilot` places the request itself, says the lane in one line (the lane, its exact prompt, why), then runs it in the session with that lane's own questions and yeses; with ` --questions none|unforeseen|business` (or the person's `SELO_QUESTIONS`) it runs each step as a fresh subagent (`rules-autonomous.md`). With ` --mockup {file}` (a validated mockup) it passes the mockup to the lane it picks; with ` --mockup` alone it has the mockup drawn first, then builds it once the person validated it, in the same session.

**Routing a free request.** A setting of the person, not of the project: `SELO_ROUTING` in the `env` block of `~/.claude/settings.json` (`scripts/settings.mjs` reads it; a new session after a change). `on`: the plugin's lane hook adds a note to every free prompt (not a slash command) in a selo project of five words or more not ending with `?`: a new request to change the application runs the `pilot` skill, said in one line (with ` --mockup` alone when the person asks to see the change first). A prompt that continues work in progress (a skill running, an iterate or mockup loop), answers a question, or asks one gets no lane. Absent or anything else: off, no note.

Two ways for the person to see a change before it is final; both need the person. Iterating never runs in autonomous mode; a mockup does only under `pilot … --mockup`, where a subagent draws it (` --relay`) and the orchestrator shows it and carries the person's changes and validation:

- **Mockup first:** `/selo-flow:mockup {request}` draws it as a static HTML file on the front's skin (`.planning/mockups/`), iterated until the person validates it (its validated mark: `rules-ops.md`), uncommitted on `baseBranch` (in a worktree, committed on its branch at once, so the lane finds it there); then either lane, or `pilot`, takes ` --mockup .planning/mockups/{file}`, commits the file with its work when it is not yet, and compares the page with it in its browser test.
- **Iterate:** `/selo-flow:fastlane {request} --iterate` runs the app and applies one change per turn, with no test, review or commit, until the person validates; then the fastlane's end runs once on the final state (the spec delta, the tests, the review, the suites, the browser test, the commits on one yes).

Every lane ends the same way: one review of the whole work, the full suites of the touched components (through `runner`), the browser test of a touched front (`rules-run.md`; only the person skips it: ` --no-browser`), the person's reading of the code with ` --guided-review` (`rules-guided-review.md`), the commit(s). After the review's fixes, the full suites run again only for the components the fixes changed.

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
- Shown to the person and committed alone, before any other change, on their yes: `docs({page}): bootstrap spec` (several pages at once: `docs(app): bootstrap specs`), body `Spec: {page} +FR-01 +FR-02 · {domain} +BR-03`, every id written out (never a range), checked with `spec-check {slug} --cite`. History keeps what was apart from what changes. Exceptions: with ` --single-commit`, written uncommitted and folded into the work's one commit, its ids joining its `Spec:` line (`rules-single-commit.md`); on a worktree's branch, without a question: it is shown at the landing, whose yes covers it; in an autonomous fastlane on `baseBranch`, without a question when the person's `SELO_MODE` is not `manual`, else its message first among the work's, on the same yes.

### The spec follows the code

Every change of behaviour updates its page or domain spec, never later than the commit that ships it:

- **Fastlane:** the delta in the same commit as the code. A delta that restates the request is applied without a question; a page with no spec file gets one from the template, FRs only for what this change touches; a page stub is bootstrapped first (**A spec written from code**), then gets the delta; a behaviour the person did not ask for is asked once, grouped, before the commit (in autonomous mode: applied and listed first under Business decisions).
- **Blueprint:** a page stub it touches is bootstrapped before the delta is drafted (its `+` ids and "before" texts come from that spec); the delta lives in the blueprint's `## Spec delta` while it is built; `build` merges it into the specs at the end (`rules-blueprint.md`).
- A refactor, a look, a fix restoring the specified behaviour, tooling: no spec change.

**The `Spec:` line.** Every commit that touches code carries one in its body, one group per file, ` · ` between them:

- `Spec: home +FR-18 ~FR-03 · todo ~BR-06` — the ids this commit adds, changes, removes;
- `Spec: pending (.planning/blueprints/{file})` — a stage of a blueprint not merged yet: its ids are not final;
- `Spec: none ({reason})` — no behaviour changed.

Before a commit that changes a spec, run `spec-check {slug} --cite "{ids of its group}"` for each file. The plugin's commit hook warns, never blocks: a code commit with no `Spec:` line (a commit touching only `plugin.json`, `package.json`, `package-lock.json` or a `CHANGELOG` is exempt), ids that do not check, a `pending` blueprint that does not exist or is already merged.

## The changelog

`.planning/changelog.md` (`templates/changelog.md`) tells what changed in the application, for someone who reads no spec: the specs say what the app does, the changelog when and how it changed. One entry per piece of work that reaches `baseBranch`, never one per commit.

- **Which work:** a blueprint's; a fastlane's of type `feat` or `fix`, or one the user sees (a look, a visible `perf`). A work of type `refactor`, `test`, `docs`, `tools`, `ops` or `chore` gets none; a review fix or a bootstrap spec belongs to its work, never an entry of its own.
- **The entry:** `- {kind} — {one or two sentences from the user's side: what they can now see or do, never an endpoint, a table or a component}`, plus ` ([blueprint](blueprints/{file}))` for a blueprint's work. The kind: `Added` for a new behaviour, `Changed` for a behaviour that changes, `Fixed` for a fix. Written in `language.repo`, the kinds too.
- **Where in the file:** under the heading `## {YYYY-MM-DD}` of the day (`timestamp.mjs`), added under the file's intro when the newest heading is not today's; the entry first under it. A missing `changelog.md` is created from the template.
- **Its commit:** the work's last commit carries it (or its fragment: **Fragments**), never a commit of its own: a build's `docs({name}): spec merged`, a fastlane's last component commit. The entry is shown with that commit's message, so the yes that covers the commit covers it; a commit made without a question (a build's `spec merged` on `baseBranch`, a fastlane's under `SELO_MODE` `supervised` or `auto`) gives the entry in the report.
- **At a landing**, the sync of a worktree's branch may conflict on `changelog.md`: two works added their entry at the same place. Keep both, this work's first, without a question. The entry then moves under today's heading when it was written on an earlier day.
- **Fragments** (the manifest's `changelog`, `docs/manifest.md`): `file`, the default, is the above. With `fragments` or `fragments-keep`, a work in a worktree writes its entry, same format, in its own `.planning/changelog.d/{worktree}.md`, committed on its branch, and never touches `changelog.md` (no sync conflict on it): entry lines only (`- {kind} — {text}`, one per work; the kind any word, the project's language), blank lines allowed, nothing else. `landing.mjs add` reads the entry from it. Under `fragments`, `landing.mjs land --yes` folds the fragment into `changelog.md` inside that work's own squash commit (today's heading, the entry first) and deletes it; under `fragments-keep` the fragment lands as it is, for the project's own release script. A malformed fragment stops its landing. A work on `baseBranch` writes `changelog.md` as above, whatever the mode.
- An entry is history: never rewritten. A later fix of the same feature is a new entry.
- **A detached project:** the changelog, its fragments and `VERSION` are the companion's (**A detached project**); the project's own commits never touch them. Under `planning: project`, the changelog and its fragments are the project's, as attached; `VERSION` stays the companion's.

## Where commits go

The current branch decides (`git branch --show-current` against `baseBranch`): on `baseBranch`, below; on another branch, the worktree variant (`rules-worktree.md`). With ` --single-commit`, also `rules-single-commit.md`.

Both variants: files named on `git add` (never `-A`, `git add .`, `-a`): it keeps build output and secrets out. Never `--amend`, never push. The `Spec:` line on every code commit. A commit is made with `-m` twice (subject, then body), the simplest form across shells. A detached project commits in two repositories: **A detached project**, **Git**.

### On `baseBranch`: one shared checkout

Work is committed on `baseBranch` as it goes: no feature branch, no squash. Several sessions share the checkout:

- **a fastlane's commits wait for one yes**: their messages shown in code blocks, all made on the person's yes, unless the person's `SELO_MODE` is `supervised` or `auto` (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `commit`), whatever the questions: under an autonomous `pilot` with `manual`, the subagent stops ready to commit and `pilot` relays the yes; a build's stage commits need none (the blueprint's yes covers them), nor does the blueprint's own commit in autonomous mode;
- commit in one command, naming the files this work wrote: `git add {new files} && git commit --only -m "{subject}" -m "{body}" -- {files}`; `--only` leaves out what other sessions staged;
- a file you must change that holds another session's uncommitted edits: do not write it; wait up to five minutes for that session's commit, else stop and name the file;
- a dirty tree is not a blocker;
- **a work's commits** are those whose subject has its scope (`({name})`), from the one that added the blueprint (`git log --diff-filter=A --format=%H -- {blueprint}`), or the fastlane's own hashes, to `HEAD`: other sessions' commits sit between them, so a review never takes the whole range;
- a suite that fails outside this work's files: list the files other sessions changed (`git status` minus this work's list), say `foreign uncommitted changes in {files}`, do not investigate, commit; the full suites at the end of the work re-run it.

## A detached project

For a team repository where the person works with selo and the team sees nothing of it (`project` BR-21, BR-22): no selo file, no `Spec:` line, no convention of selo in the project's history. Its selo home lies in a repository of the person's own, the **companion**: when Selo Ops has a vault (« Coffre », `settings` BR-37), the vault itself, the home its folder `{vault}/Artefacts/{folder}` on the vault's current branch, recorded in the project's git folder (`{git-common-dir}/selo/home.json`, `landing.mjs home`), never in its checkout (`project` BR-37); else its base checkout holds no `selo.yaml` but `.selo/`, a clone of the person's private repository (the companion), left out of the project's versioning by the project's `.git/info/exclude` (with `.claude/worktrees/` and `.claude/local/`). The companion is **shared** by all the person's detached projects (`project` BR-28, BR-29): each holds one folder of it, `.selo/{folder}/`, its **selo home**, on its own orphan branch `{folder}/{baseBranch}`, which holds that folder only. A companion of its own made before BR-28 holds the project's files at its top (`.selo/selo.yaml`): its home is `.selo/` itself and its branch `{baseBranch}`, read and landed as before, never migrated. `/selo-flow:setup detached` makes one, or converts an attached project (`project` BR-23); the manifest says it (`detached: true`, `home`, `companion` the clone's top, `folder`, `companionBranch`); an attached project (`home` is `root`) reads none of this section. Below, `{home}` is the manifest's `home` (`{vault}/Artefacts/{folder}`; a worktree's `.selo/Artefacts/{folder}`; `.selo/{folder}`; or `.selo` folder-less) and `{companion}` its `companion` (the vault, a worktree's `.selo`, or `.selo`): never write `.selo` where the manifest gives them. A project made detached in `.selo/` keeps it, no migration.

- **Paths.** Every selo file a rule or a skill names at the root is read and written at the same path under `{home}/`: `selo.yaml`, the root `CLAUDE.md`, `.planning/…`, `VERSION`, `selo-run.mjs` (run from the root: `node {home}/selo-run.mjs`), `.claude/rules/*.md` as `{home}/rules/*.md`. A component's instructions are `{home}/components/{name}.md` (its `file`); the team's own `CLAUDE.md` files, `.claude/settings.json`, `.gitignore`, `package.json` and `docs/` are never written by selo. Code, components' paths, commands and runs stay at the root. Selo's scripts find the home themselves (`spec-check` reads the sheets, blueprints and worktrees of the companion; its `--merge` gives the sheets' paths from the checkout, `{home}/.planning/…`, absolute for a home outside it, the vault's).
- **Instructions.** Claude Code loads the team's `CLAUDE.md` files only; the plugin's hook gives `{home}/CLAUDE.md` and `{home}/rules/*.md` to the session at its start and to each subagent at its start (a rule with `paths:` as one line, read when its files come); an agent that finds no `{home}/CLAUDE.md` text in its context reads it before anything else. The plugin and its permissions are the person's user settings (`~/.claude/settings.json`), never the project's.
- **Git.** Two repositories, two histories. A selo file is added, committed, logged and listed in the companion: `git -C {companion} add {paths}`, `git -C {companion} commit --only -m "{subject}" -m "{body}" -- {paths from the companion}` (`{folder}/.planning/…`, the manifest's `folder`: `Artefacts/{name}/…` in the vault), `git -C {companion} log -- {path}`; a companion commit touches its project's folder only, never another's, the companion's top nor LifeOS (BR-29: the commit hook refuses a path outside it; the vault's sync stages none of `Artefacts`, `life` BR-06); the code in the project's repository, as **Where commits go** says, except: its subjects in the team's convention (`.selo/CLAUDE.md`, « Team commits »), no `Spec:` nor `Code:` line, no changelog nor `VERSION` change, never a selo path: under `.selo/`, or a stray `.planning/…`, `selo.yaml`, `VERSION` or `selo-run.mjs` at the root (the commit hook refuses each). A work that changes code commits the project first, then the companion: specs, blueprint ticks, changelog entry, with selo's message and its `Spec:` line, and a last body line `Code: {short hash of the project's commit}` (a work with several project commits: the last one's). A work that changes only selo files commits the companion alone, no `Code:` line. A commit question shows both messages. In a worktree, where **Writing code** forbids `git -C`, the companion's command runs after a lone `cd .selo`, then a lone `cd` back; where the working folder does not carry (a subagent), `git -C .selo` is the one `-C` allowed: the companion lies inside the worktree. In the base checkout of a vault home, `git -C {vault}` is the companion's command (the vault lies outside the checkout; the home is in the person's `permissions.additionalDirectories`).
- **Worktrees.** A selo worktree (`rules-worktree.md`) holds the companion's at `{worktree}/.selo`, on a branch of the same name (in the vault, which every project shares, `{folder}/{branch}`), local to this project's clone (the vault's), made from the companion's `companionBranch` (`{folder}/{baseBranch}`, `{baseBranch}` folder-less, the vault's current branch): right after the project's worktree is made, and in a worktree found without it before any other step, `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion {worktree path}` (from the worktree or the base checkout; already there: said). Never `git -C {main}/.selo` (nor the vault) from a worktree: its isolation refuses it. The project's git leaves `.selo/` out, so a worktree with uncommitted companion work looks clean: commit the companion before leaving a worktree, and remove one only through selo (`land`, « Nettoyer »), never with `git worktree remove` or a session's worktree tool, which delete its `.selo/` unseen. A worktree found without its companion is said by the manifest and the instructions hook (`landing.mjs companion`); its commits stay guarded.
- **Landing** (`rules-landing.md`). Step 3 squashes both branches: the project's into one commit in the team's convention, then the companion's into one with selo's message, its final `Spec:` line and no `Code:` line (the landing adds it); then one `landing.mjs add {worktree path}`, which records the companion's commit as the entry's `companion` (none when its branch adds nothing) and reads the fragment from it. Step 4's `land --yes` checks both sides before either commits (a conflict on either: exit 3, nothing landed), commits the project's squash (a body in selo's format, with a `Spec:` or `Code:` line, dropped: the team's commit keeps its subject), then the companion's in the base checkout's companion (`.selo/`, or the vault, refused with exit 3 when on no branch or mid-merge or -rebase, landed at the next `land`), on its `companionBranch`, its body ending with `Code: {hash}` (a companion commit failing after the project's: the entry keeps the project's commit, and the next `land` lands the companion alone with it), and removes both worktrees and branches. `resync` merges both branches before squashing either; a conflict is resolved in the folder it names (`{worktree}` or `{worktree}/.selo`); `spec-check --renumber {worktree}/{home}/{file}` renumbers in the companion.
- **`planning: project`** (the manifest's `planning` equals its `root`; `project` BR-41): the team versions its own `.planning/` (sheets, blueprints, mockups, the changelog and its fragments, ideas, technical debt) at the root, in the project's repository and its branches, as an attached project does; the home holds selo's own files only. The rules above read `.planning/…` at the root: `spec-check` and the export read it there; a work's specs, blueprint ticks and changelog entry go in the project's commits, which carry its `Spec:` line (subjects in « Team commits », never a `Code:` line, never another selo path); the companion commits only selo's files, and a companion commit staging `.planning/` is refused. At a landing, the project's squash keeps its `Spec:` line and folds its fragment; the companion's entry is none when its branch adds nothing.
- **Never pushed**, either repository: the person pushes both (the companion's project branch `{folder}/{baseBranch}`, which no other project's clone commits on; the vault's branch, which Selo Ops' sync pushes).

## Commits

`{type}({scope}): {summary}`, type in `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `tools`, `ops`, `chore`. The scope: a blueprint's commits use the blueprint's name (`feat(due-date): api — optional due date on a todo`); a fastlane commit uses the page it touches (`fix(home): …`), else the domain sheet (`fix(todo): …`), `app` for the shell, `tooling` for the tooling. A stage commit is `{type}({name}): {stage} — {summary}`. The project's `docs/CONTRIBUTING.md` wins.

A commit that needs the person's yes shows its exact message (subject and body) in a code block, as the last text of the turn, in the same message as the question or the call that shows it (a next-step box with a yes button is fine); never a bare "Commit?". The yes approves the commit and its message. A commit made without a question (a stage) uses the subject announced beforehand: the blueprint's Stages line, or the one stated before coding; when the work drifted, the report says the subject used and why.

**The message style**, the person's `SELO_COMMIT_MESSAGE`, for all their projects or for one (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `commitMessage`, read before a work's first commit, never guessed), says what comes under the subject, in every commit of every lane, whatever body a rule or a skill describes:

- `detailed` (default): the body as each rule and skill describes it;
- `short`: one or two lines, what changed and why;
- `subject`: nothing.

It only shortens: it never adds a body the project's commits do not use, and a body the team's own convention requires (`docs/CONTRIBUTING.md`, « Team commits », a commit check) stays, as short as that convention allows.

The `Spec:` line stays at every style wherever this project's commits carry one (**The `Spec:` line**; a detached project's own commits have none, except under `planning: project`), as do a companion commit's `Code:` line and the trailers: each on its own line, none counted. What a shorter style leaves out is not lost: the Business decisions, a fastlane's Technical defaults (a blueprint holds its own) and the conflicts resolved, with their choices, are listed one line each in the work's report, after its counted lines, a subagent's for its orchestrator to relay; the landing shown by the worktree session gives the Business decisions, as at every style. The person's yes covers the message as shown, already in its style.

## Subagents

The session leads: it plans, decides, writes. Each subagent is spawned with its role's model and effort from the resolved manifest's `models` and `efforts`, settings of the person, not of the project: `SELO_MODELS` (the preset, `standard` by default), `SELO_MODEL_{ROLE}` and `SELO_EFFORT_{ROLE}` in the `env` block of `~/.claude/settings.json` (`docs/manifest.md`, "Models"; a new session after a change):

- `reviewer`: every review, always a subagent (it has no stake in the code);
- `runner`: a command whose output floods the context (a full suite, a build, a lint run), a long file or log to read; it returns the errors with `file:line`, or a summary; without the Agent tool, `node ${CLAUDE_PLUGIN_ROOT}/scripts/quiet.mjs {command}` stands for it;
- `Explore` (`models.explorer`, `efforts.explorer`): a broad search; for a task that needs judgment, `general-purpose` on `models.implementer` and `efforts.implementer`.

Always pass the role's model, and its effort when set: the Agent tool's `effort: {efforts.{role}}`, on whatever model the call runs, which the person's setting asks for explicitly (the instruction that tool wants before it takes one). An effort that is `null`: no `effort` on the call, Claude Code's own rules apply. It never changes the session's own effort. The plugin's model hook is the guard, not the source. It holds `reviewer` and `runner` to their role's model and effort whatever the call names (unless its prompt opens with the override lines, below), `Explore` and `Plan` to those of `explorer` and `planner` when the call names none, and leaves any other agent as called (`docs/manifest.md`, "Models" and "Efforts").

**A model or an effort the person asks for a review** (` --model {model}`, then ` --effort {level}`, on `review`, and on `fastlane`, `build` and `pilot` for their review step, `pilot` passing it to a fastlane or build lane, never to `blueprint`: its lane's later build takes them again; a request naming one for the review, « en fable », « avec opus », « en effort max », reads as it) goes to every `reviewer` the skill starts: `model: {model}`, and the prompt's first line `Model override: {model} (asked by the person)`; `effort: {level}`, and the line `Effort override: {level} (asked by the person)`, first, or right after the model's. The hook lets the call through on what its lines name (its denial of a reviewer on another model or effort names these options); a value equal to the role's needs no line. One given without the other: the role's setting stands for the other. ` --effort` takes `low`, `medium`, `high`, `xhigh`, `max`: any other level stops the skill before any work, naming the five. They hold for this work's reviews only: the person's role settings are never written. Without the lines, the hook enforces the role as above.

Put the role first in the spawn's description (`runner · web tests`). A blueprint or an implementation is not a subagent's job, except under an autonomous `pilot`. A subagent without the Agent tool runs its commands itself through `quiet.mjs` (`OK` or `FAILED`, the exit code, the summary and error lines, capped) and says what it could not delegate.

**A build, test or lint command's output never reaches an agent's context raw** (git and selo's own scripts stay as they are: their output is read)**:** through `runner` where the Agent tool exists, else through `quiet.mjs`; the rule, not an option (one stage's context once held ~140k tokens of shell output). While a stage iterates, only the tests it touched run; each component's full suite runs once, at the end of the work.

**A subagent's report** to its orchestrator: at most 10 lines, in the caveman voice (`reference/caveman.md`): its commits, `Spec:` lines, decisions, what was not run, open points; commit messages awaiting a yes come after, verbatim, not counted. The orchestrator relays it, never the subagent's transcript.

## Decisions

Recorded in two lists, in the blueprint (in the fastlane, in the commit body and the report; under a shorter message style, the report alone: **Commits**): **Business decisions** (at most five: a rule, a label, a scope, a new page or domain sheet, what the person would want to check) and **Technical defaults** (the rest, one line each), `- {question} → {answer} ({reason})`. Those `build` takes go under `### Decided during build` (`rules-blueprint.md`). A spec holds no decisions.

## Writing code

How `fastlane` and `build` write application code; the reviewer checks it (its **Simplicity** check). Less code is fewer tokens written, read and reviewed, and fewer bugs.

- **Only what is asked:** what the request or the blueprint says, nothing more: no extra feature, refactor, comment or doc on code you did not change.
- **Reuse before writing:** an existing helper of the project, then the framework, then the language's standard library, then an installed package, then new code. A new dependency is a Technical default.
- **The smallest change that works:** no abstraction for one use (an interface with one implementation, a helper called once, a layer the component's `CLAUDE.md` does not declare), no option or parameter nobody sets, no code for a case the specs and the request do not name. Editing or deleting code beats adding it.
- **Never cut to write less:** validation, error handling, authorization and scope checks, data safety, accessibility, i18n, and the tests the lane requires.
- **Tests first, every edge:** before the code, list every state transition the rule touches and every absent or replayed input (a missing field, a second submit, a repeated call), and give each a test; reviews keep finding these missing.
- **A deliberate shortcut is said:** a Technical default (in `build`, under `### Decided during build`) that names its limit; one the project will have to pay back also gets its line in `.planning/technical-debt.md`, in that file's format.
- **Reading the code:** `Read` with `offset`/`limit`, or `Grep`, never `cat` of a whole file through Bash; a long file or log goes through `runner`, which returns a summary.
- **In a worktree, one simple command per call:** no `cd … &&`, no `git -C`, no loop over git, no heredoc (Claude Code's worktree isolation refuses them). A component's command runs in its folder by a lone `cd {path}` call (a landing session never: `rules-landing.md`, **Who lands**), then the command alone, then a lone `cd` back to the root (the working directory carries to the next call in a main session); where it does not carry (a subagent such as `runner`), the command names the folder itself, through its tool's folder option or a path argument (the stack pack gives it). A script is written with `Write` in a temp folder, then run alone.

## Language

Talk to the person in `language.chat`. Write everything in the repository in `language.repo`: code, identifiers, comments, contracts, tests, commit messages, blueprints, specs, instruction files. User-facing strings follow the application's own rules. Messages between agents use the caveman voice (`reference/caveman.md`); rewrite in normal prose what the person reads.

## Hard rules

- **Never push.** No `git push`, no publishing a branch. A human pushes.
- **Never run `integration_tests`** or a suite calling real external systems unless the person asked, in this session, naming them. "Check" or "why does this test fail" is not such a request: give the filtered command instead.
- **Silence is not approval.** A blueprint, a spec written with the person, a landing on `baseBranch`: committed only after their yes. The person's own settings are standing yeses, never guessed: `SELO_MODE=supervised` (a fastlane's commits), `SELO_MODE=auto` (those and a landing). A landing request from Selo Ops carries the person's yes (` --yes` on `/selo-flow:pilot land`, `rules-landing.md`, **Who lands**); a worktree's own squash on its branch needs none.

## End of turn

**The end report** of a skill that talks to the person: the answer first (what was done, or what blocks), at most 5 lines of prose; what a yes needs (the commit messages in code blocks, the landing shown) comes after, not counted; then what `rules-ops.md` **End of turn** asks: the done footer when the job committed, else a `Status:` line; never the done footer while a work waits on the person (**A paused work**, same file). A subagent's report follows **Subagents** instead.
