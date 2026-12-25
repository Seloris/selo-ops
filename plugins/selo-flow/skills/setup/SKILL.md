---
name: setup
description: "Set up the current repository as a selo project (interview, selo.yaml, CLAUDE.md files, .planning/, settings, launcher), or as a detached one whose selo files live in a private companion repository (.selo/), or convert a selo project into one, add a component, switch a skin, re-apply a stack pack, write page stubs' specs from the code, or bring a project up to date with the installed plugin. Use on /setup or when a repository has no selo.yaml."
argument-hint: "[detached [--planning project] | component {c} | skin {c} {skin} | stack {c} {stack} | specs [page …] | update]"
---

# Set up a project

Turns the repository the session opened into a project the selo workflow can run on. It writes instructions and, for a component whose stack pack ships a code skeleton, copies that skeleton into its empty folder so the first stage starts on green commands; it writes no application code of its own.

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` first, `rules-specs.md` when it writes page stubs or specs, `rules-detached.md` for a detached project, `rules-commits.md` before a commit, and `rules-ops.md` before the turn's last message. Talk to the person in their language from the first message (ask in the language they used).

## Modes

First, in a worktree (`git rev-parse --git-dir` differs from `--git-common-dir`) whose base checkout (the folder holding `--git-common-dir`) is a detached project (it holds `.selo/selo.yaml` or `.selo/{folder}/selo.yaml`, or its git folder records a home in the vault, `selo/home.json`) while this worktree has no `.selo/`: refuse every mode, the full setup above all (it would write selo's files into the team's repository); the worktree lacks its companion: `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion {worktree path}` (`node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` says it too).

- `/selo-flow:setup` with no `selo.yaml` at the root: full setup (below). An empty folder is fine: `git init` with the base branch when there is no repository yet; the person brings the code, or the stack pack's skeleton does.
- `/selo-flow:setup detached`, on a repository with no selo file yet, or on an attached selo project to convert (its selo files moved to the companion, removed from the project in one commit): a **detached project** (`rules-detached.md`), every selo file in its selo home, its folder of the person's vault (`project` BR-37) or of a private companion repository cloned in `.selo/`, nothing in the project's history (with ` --planning project`, `.planning/` stays the project's, `project` BR-41): `${CLAUDE_PLUGIN_ROOT}/skills/setup/detached.md`, read only then, says how.
- `/selo-flow:setup` with a manifest (`selo.yaml`, or a detached project's `{vault}/Artefacts/{folder}/selo.yaml`, `.selo/{folder}/selo.yaml` or `.selo/selo.yaml`; in a detached project every path below is under its home, the manifest's `home`, as `rules-detached.md` says): say what exists and offer the partial modes, `update` first when the manifest's `selo` version is older than the plugin's (or absent), or when the project is still 1.0 (a `selo-flow.yaml` or a `factory.yaml` instead of `selo.yaml`, or a `.planning/features/*/00_spec.md`).
- `/selo-flow:setup component {component}`: interview for one component, write its `CLAUDE.md`, add it to the manifest's `components`.
- `/selo-flow:setup skin {component} {skin}`: give a front component a skin, or switch it (one of `${CLAUDE_PLUGIN_ROOT}/skins/`; list them from the table of `skins/README.md` when the skin is not given). Sets `skin: {skin}` in the component's `component` block, copies `${CLAUDE_PLUGIN_ROOT}/skins/{skin}/tokens.css` over the tokens file its stack pack names under `## Skin` (else the one its `## Design` section names, else ask), creates the pack's `overrides.css` beside it only when absent (never overwrite it: it is the application's), and adds the pack template's `## Design` section to the component's `CLAUDE.md` when it has none. The fonts follow when the pack has a font table under `## Skin` and the component holds the fonts file it names: the previous skin's row packages removed, the new row's installed, the fonts file rewritten (see Fonts below). Beyond these files (the tokens, the fonts file, the package manifest and its lock file) it never edits application code: wiring the theme files into an existing front that lacks them (imports, fonts file, shared components) is a blueprint's work, and the next prompt says so (`/selo-flow:blueprint apply the {skin} skin to {component}`). Runs the manifest check and the component's `build`, then proposes one commit (`tools(tooling): {component} skin {skin}`, body `Spec: none (tooling)`).
- `/selo-flow:setup update`: bring the project up to date with the installed plugin, as **Update** below says.
- `/selo-flow:setup specs [page …]`: write the spec of every page stub from the code, or of the stubs named, as **Specs** below says.
- `/selo-flow:setup stack {component} {stack}`: re-apply a stack pack's template to an existing component (its `CLAUDE.md` is rewritten: ask first, and keep its Conventions section; the component keeps the pack options its `CLAUDE.md` shows, see Pack options below); when the component's path holds no code (nothing but its `CLAUDE.md`), its skeleton is copied with the skin's tokens and fonts, installed and verified as in the full setup.

## Full setup

### 1. Look around first

Facts you collect yourself, never ask: `git rev-parse --abbrev-ref HEAD` and `git branch -a` (base branch candidates), the top-level folders and the obvious component roots (a build tool's root file under a folder: `package.json`, `pyproject.toml`, `go.mod`, a solution or workspace file…), existing `CLAUDE.md`, `AGENTS.md`, `.claude/`, `docs/CONTRIBUTING.md` (never overwrite them silently: show what you would change). List the stack packs available: the folders of `${CLAUDE_PLUGIN_ROOT}/stacks/`, each with the `README.md` first line as its description. A front component root that already holds code (more than a `CLAUDE.md`) is an **existing front**: it gets the route scan (round 2, item 9).

### 2. Interview

In the `grill` format (the session's question tool, 1 to 4 questions per call, the recommended answer first, in the person's language; numbered questions in chat only without that tool). Round 1, the project:

1. **Name** (recommended: the repository folder name) and a one-line description.
2. **Base branch** (recommended: the current one if it is `main`, `master` or `develop`, else `main`).
3. **Languages**: chat (recommended: the one they are writing in) and repository (recommended: `en`); the application's own UI language.
4. **Components**: the list, from what you found (recommended: one per detected root, named `api`, `web`, `db`, `worker`… by kind), with their order of implementation (which needs which).
5. **Services and ports**, only when the repository shows the need: a process the components need that is neither one of them nor a system service (an emulator, a queue: a compose file, a script, a hook that starts it) is proposed as a `services` entry (name, fixed port, start command that stays in the foreground: `docker compose up`, never `-d`; the components that need it); dev commands that ignore `PORT`, as `fixed_ports: true`.
6. **Sign-in**: whether the application has accounts to sign in with (recommended: from the description). It decides the `logins` file and the packs' authentication placeholders.

Round 2, one round per component (merge small ones):

1. **Path** (relative to the root), **kind** (`api`, `front`, `db`, `worker`, `lib`) and a one-line **description** (the title of its `CLAUDE.md`: `# {{name}} — {{description}}`).
2. **Stack**: one of the packs, or free text for a stack with no pack.
3. **Layers**, in implementation order (recommended from the pack, else a sensible default for the kind: `[Domain, Application, Infrastructure, Api]` for an API, `[data, pages, ui]` for a front).
4. **Commands**: `build`, `test`, `lint` (with `{files}` where the changed files go), and when relevant `prepare`, `handoff` with the handoff file, `integration_tests` with `{filter}`; recommended from the pack, else from the detected tool (`npm run build`, `make build`…). Leave out what the component does not have (a front with no unit tests has no `test`).
5. **Skin** for a front: one of `${CLAUDE_PLUGIN_ROOT}/skins/`, each with its one-line look from the table of `skins/README.md` (recommended: `modern`).
6. **Port** of a front's dev server (recommended: the one its dev server uses; a front with a `port` is browser-tested) and, when the application has a sign-in, the **logins** file (recommended: `.claude/local/test-logins.md`); no `logins` otherwise.
7. **Local run**: how to start it and its dependencies, for the component's `CLAUDE.md`; for a component that runs a server, its `serve` command (recommended from the pack, with any prerequisite chained before it, else the detected dev script) and, for a component that is not a front, its `port` (where it answers locally); then its `demo` command and `demo_port` (recommended from the pack: seeded data on its own port), which `try` runs on by default; `reloads: true` in its block when its dev server picks up code changes by itself. `port` and `demo_port` are base ports (a run on slot n adds 10 × n); they go where the pack's template puts them (its component block), else in the component's entry of `selo.yaml`.
8. **Pack options and placeholders**: when the stack has a pack, first each option its `README.md` lists under `## Options` for the component (recommended: the option's default), then the values it lists under `## Placeholders` that the items above did not give, those of the options taken included, each with the recommended value the pack states. An optional placeholder left empty drops its line; a placeholder of an option not taken is not asked.
9. **Route scan**, for an existing front only: scan its routes now and give each page an empty spec (recommended), or later (`/selo-flow:setup specs`). On the yes, run **Route scan** below once the components are known; its list is validated in the next round.

Stop asking when every value is known. Offer the `grill` skill once, in one line, for a project with many open choices; never start it unasked.

### 3. Write

Into the project, from the plugin's `${CLAUDE_PLUGIN_ROOT}/templates/`, filling the `{{placeholders}}` and dropping the lines of empty optional values:

| File | From | Notes |
|---|---|---|
| `selo.yaml` | `templates/selo.yaml` | the manifest; `{{fixed_ports}}`: `true`, or its line dropped; `{{services}}`: the whole `services:` block, or its line dropped; `{{plugin_version}}` is the `version` of `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`. |
| `CLAUDE.md` | `templates/CLAUDE.md` | description, hard rules, glossary table (empty), local development (the components' Local run sections condensed in stage order: what to start first, on which url, what each needs). An existing `CLAUDE.md` or `AGENTS.md`: keep its content below the template's, and show the merge before writing. |
| `{path}/CLAUDE.md` per component | the pack's `templates/{kind}.CLAUDE.md` when the stack has a pack and a template for that kind, else `templates/component/CLAUDE.md` | the `component` block, structure, conventions, testing, local run. |
| `.claude/settings.json` | `templates/settings.json` | the `selo` marketplace known and the plugin enabled (`{{selo_marketplace}}`: the folder holding the marketplace's `.claude-plugin/marketplace.json`, or its repository: the value an existing `.claude/settings.json` already has, else walk up from `${CLAUDE_PLUGIN_ROOT}` to that file; the plugin's own folder is not the marketplace), push denied, the timestamp, manifest, spec-check, run and landing scripts and the ops marks allowed, `instance.mjs lend` asked. Merge into an existing file, never replace it. |
| `.claude/rules/planning.md`, `.claude/rules/memory.md` | `templates/rules/` | as is. |
| `selo-run.mjs` | `templates/selo-run.mjs` | as is: the launcher that starts the app outside a session (`node selo-run.mjs [component \| all] [--demo]`, `rules-run.md` **Running the app**); it finds the plugin installed for the project and runs its `run.mjs`. |
| the launcher's shortcut | the used packs' `## Ports` section | only when a pack names one (`react-express`: `npm run app` in a root `package.json`): written as the section says, each script added when missing, an existing file merged, never replaced. |
| `.planning/technical-debt.md`, `.planning/ideas.md`, `.planning/changelog.md` | `templates/technical-debt.md`, `templates/ideas.md`, `templates/changelog.md` | `pages/`, `domain/` and `blueprints/` are created by the first spec or blueprint (or the route scan's page stubs), never with a placeholder file. |
| `.planning/pages/{slug}.md` per validated route | **Route scan** below | only for an existing front scanned in round 2: one page stub each, committed apart (step 5). |
| `docs/CONTRIBUTING.md` | `templates/docs/CONTRIBUTING.md` | base branch filled in. An existing one is kept and shown for the person to reconcile. |
| `.claude/local/test-logins.example.md` | `templates/test-logins.example.md` | only when a component has `logins`. |
| `.gitignore` | the used packs' `gitignore` files | adds `.claude/local/` and the lines of each used pack's `gitignore` file (when the pack has one), each line when missing. |
| the skin's tokens per front component | `${CLAUDE_PLUGIN_ROOT}/skins/{skin}/tokens.css` | copied as is to the path the pack names under `## Skin` (react-express: `src/shared/ui/theme/skin.css`), after the skeleton; the pack's `overrides.css` is created when absent. A front with no pack: `skin: {skin}` in its block (`{{optional_fields}}`) and a `## Design` section naming the tokens file the person chose (recommended: `src/theme/skin.css`). |
| the skin's fonts per front component | the pack's font table under `## Skin`, the row of the skin | only when the pack has a font table and the component received its skeleton: the fonts file the pack names written with the row's imports, and the row's packages installed, pinned, with the pack's command, after the skeleton's install. See Fonts below. |
| `{path}/**` per component | the pack's `skeleton/{kind}/` when the pack has one for that kind | only when the component's path holds nothing but its `CLAUDE.md`: every file copied as is, placeholders filled, then the install command the pack's `README.md` names under `## Skeleton`, run from the component's path. A folder that already holds code is left alone, and the person is told so. |

**Fonts.** The skin's `SKIN.md` names its faces and weights; the stack pack decides how they load. A pack that self-hosts them has a font table under `## Skin`: one row per skin, the pinned packages and the exact import lines of its fonts file. Read the skin's `SKIN.md` and check that the row covers its faces; then use the row as written, never a package or weight guessed from `SKIN.md`. A face of `SKIN.md` the row lacks is a gap of the pack: say so. A row with no package (a skin on system fonts) leaves the fonts file empty and installs nothing. A skin the table does not list yet (a new skin) is a gap of the pack: say so, leave the fonts file empty (the tokens' fallback stack applies), and propose the row as a plugin change.

**Pack options.** A component that took an option's non-default value (the pack's `## Options`) is set up from the pack with that value's folder laid over it: wherever `setup` reads a pack file for the component (its template, its skeleton, its `gitignore`), here as in `setup stack` and `setup update`, the file at the same path under `options/{option}/{value}/` wins, and the files the section says to leave out are not copied. The option is not written to the manifest: the section says how a component's `CLAUDE.md` shows it, and `setup stack` and `setup update` read it back from there (in doubt, ask).

**Tagged blocks.** The plugin's parts of a file the project also writes in (the root `CLAUDE.md`, `docs/CONTRIBUTING.md`, `.claude/rules/memory.md`) sit between `<!-- selo:begin {id} -->` and `<!-- selo:end {id} -->` lines, as the templates carry them: write them with their tags. `setup update` rewrites what is between them and nothing else; the project writes outside them.

**Route scan.** How an existing front's pages are found, here, in `specs` and in `from-1.0.md` step 2:

1. **Read the routes**: where the stack pack's `README.md` says under `## Routes`; with no pack or no such section, an `Explore` subagent (`models.explorer`, `efforts.explorer`) reads the front (its router, its page folders) and returns each route's path and page module. Leave out what is not a page: a layout (the shell: `domain/app.md`), a redirect, not found.
2. **Validate the list**, one grouped question: each route with its recommended slug (a business name from the page module or the path, as `rules-specs.md` **Specs: pages and domains** say: `/` → `home`, `/todos/:id` → `todo-detail`), the routes the pack's reading could not place named apart. The person renames a slug, merges two routes into one page, or drops one.
3. **Write a page stub** per validated route, `.planning/pages/{slug}.md` (`pages/{component}/{slug}.md` from the second front on), never over an existing file: the template's title (the page's business name) and header line (`Route: {path}`, no `Domain:` yet), then the line `Status: to bootstrap`, nothing else. `rules-specs.md` **Specs: pages and domains** say what that line means; `/selo-flow:setup specs`, or the first fastlane or blueprint on the page, writes its FRs.

A pack's skills are not copied: they stay in `${CLAUDE_PLUGIN_ROOT}/stacks/{stack}/skills/` and the skills read them from there (`rules.md`, **The project**). Write each file with its exact content: no shell expansion of `$`, backticks or `{{…}}` on the way (the Write tool, or a quoted heredoc).

### 4. Verify

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` and show the resolved manifest's summary (name, base branch, the model of each role from the person's settings, stages with their commands). Fix whatever it reports. Then, for each component that received a skeleton, run its `build` and `test` commands as the resolved manifest gives them, from the component's path: both must pass with the skeleton alone. A failure is a defect of the pack, not of the project: report it with the output and stop short of patching the skeleton in the project.

### 5. Commit

Propose one commit of the files written, the copied skeletons and their lock files included (never the installed dependencies: the pack's `gitignore` covers them), with its message in a code block (`tools(tooling): selo setup`, and a body listing the files and ending with `Spec: none (tooling)`), and make it on the person's yes. The route scan's page stubs, when there are any, are a second commit made on the same yes, shown beside the first in its own code block: `docs(app): bootstrap specs`, the body listing each stub with its route and ending with `Spec: none (page stubs, to bootstrap)`. Never push. Then the next prompts, `Next:` lines of the done footer:

- `/selo-flow:run`: the app on this worktree's slot, its URLs (outside a session `node selo-run.mjs`, or the pack's shortcut).
- `/selo-flow:blueprint {first page or feature}`.
- `/selo-flow:setup specs`: only when page stubs were written, their FRs from the code, all at once.
- `/selo-flow:fastlane {a small change to try the loop}`.

And, when a component's stack has no pack, say in one line that its `CLAUDE.md` Conventions section is the place to grow its rules, and that a pack can be made from it later (`${CLAUDE_PLUGIN_ROOT}/stacks/README.md`).


## Specs

`/selo-flow:setup specs` writes the spec of every page stub (`rules-specs.md` **Specs: pages and domains**) from the code; `/selo-flow:setup specs home todo-detail` only of those. `rules-specs.md` **A spec written from code** says what goes in it. A 1.0 project: `rules.md`, **A 1.0 project**.

1. **The pages.** Every `.planning/pages/**/*.md` with a `Status: to bootstrap` line, or the slugs named: a named page that already has its spec is skipped and said; a name with no file is not a page (say so, and offer it as a stub). No page spec at all and a front that holds code: run the **Route scan** first (its list validated, its stubs written), then go on with them.
2. **Explorers.** One `Explore` subagent (`models.explorer`, `efforts.explorer`) per page, in parallel, each with the page's route and module (from the scan, or the router), a caveman-voice task: read the page and what it calls, return the zones in the order the person meets them, the behaviour of each as candidate FRs, the rules it relies on with where they are enforced (the page, the API), and what looks wrong (a bug, a dead path, a difference with another page). Observed behaviour only; they write nothing.
3. **Write**, in this session: the page specs from `${CLAUDE_PLUGIN_ROOT}/templates/planning/page.md`, the rules found on several pages or in the API to domain sheets (`templates/planning/domain.md`, or the existing sheet, its next free ids), each page citing them; the doubts as `Q-NN`. Then `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs {slug}` on every file written.
4. **Show it**, one round: a link to each file, its FRs counted by zone, the domain BRs in full, every `Q-NN` in full. The person corrects a reading with targeted edits; then **one yes** for the whole set, the commit message in a code block: `docs(app): bootstrap specs` (one page: `docs({page}): bootstrap spec`), body the files and the `Spec:` line of every file, every id written out, never a range (`Spec: home +FR-01 +FR-02 +FR-03 · todo +BR-01 +BR-02`), checked with `spec-check {slug} --cite` first. On the yes, commit those files alone, as `rules-commits.md` **Where commits go** says. Never push.
5. **Next prompt:** `/selo-flow:review {slug}` for a page whose reading the person doubts; else the lanes (`/selo-flow:fastlane`, `/selo-flow:blueprint`).

## Update

`/selo-flow:setup update`: `${CLAUDE_PLUGIN_ROOT}/skills/setup/update.md`, read only then, says how.
