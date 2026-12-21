# setup update

`/selo-flow:setup update` brings a project set up by an earlier version up to date with the installed plugin: the routine steps on every update, and, for a 1.0 project, the steps of `${CLAUDE_PLUGIN_ROOT}/skills/setup/from-1.0.md`, read only then, that move it to the 2.0 layout. A project from before 3.0.0 still has the old plugin enabled (`selo@selo` for a 2.x project, `selo-flow@selo-flow` for a 1.0 one): the person installs this one first (`claude plugin install selo-flow@selo --scope project` from the same marketplace folder) and uninstalls the old one (`claude plugin uninstall selo@selo --scope project`), opens a new session, then runs `/selo-flow:setup update`, which rewrites the project's settings to it.

## 1. Version and shape

- **A detached project** (`rules.md`, **A detached project**): every file below is the one under `.selo/` (`.selo/selo.yaml`, `.selo/CLAUDE.md` with its `detached` block rewritten from `templates/detached.md`, `.selo/rules/`, `.selo/selo-run.mjs`, `.selo/.planning/`); `.claude/settings.json`, `.gitignore`, `docs/CONTRIBUTING.md`, the launcher's shortcut, the skins' tokens and the components' own `CLAUDE.md` are the team's, never touched; the plugin's permissions are checked in the person's `~/.claude/settings.json` and proposed there. Its commit is the companion's (`git -C .selo …`).

- The plugin's version is the `version` of `${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json`.
- The manifest is `selo.yaml`. A 1.0 project has `selo-flow.yaml`, a project from before 1.0.0 `factory.yaml`: `git mv {old} selo.yaml` first, then run the manifest script. The project's version is its `selo` (or, in a renamed manifest, the old `selo-flow:` key, which the script reports as unknown); none: before 1.0.0.
- **A 1.0 project** is one whose manifest was renamed here, whose version is below 2.0.0, or that has a `.planning/features/*/00_spec.md`. It gets the steps of `from-1.0.md`: read it now.
- Already the plugin's version and not 1.0: say so and stop.

Look first, ask once, write after: collect every fact of the steps below, put the questions (and those of `from-1.0.md`) to the person in one round, grouped, the recommended answer first, then write.

## 2. Routine steps

1. **Tagged blocks.** In the root `CLAUDE.md`, `docs/CONTRIBUTING.md` and `.claude/rules/memory.md`, rewrite each block from its template, placeholders rendered from the manifest (one the manifest does not hold, such as `{{ui_language}}`, keeps the value the block had): what is between a block's two tags is replaced, nothing outside them moves. The 1.0 tags (`<!-- selo-flow:begin {id} -->`, `<!-- selo-flow:end {id} -->`) are the same blocks, rewritten with the `selo:` tags. A block the template has and the file lacks is inserted after the block that precedes it in the template; a block the template no longer has is removed. A file with no tag at all (a project from before 1.0.0) is rewritten from the template once, carrying over the project's own parts into it (description, glossary rows, local development, memory entries and known failing tests, what the project added to `CONTRIBUTING.md`); the report asks the person to read its `git diff`.
2. **The plugin's own files** are overwritten from the templates: `.claude/rules/planning.md`, `selo-run.mjs` (written when absent), `.claude/local/test-logins.example.md` when a component has `logins`, and each front's skin tokens file (the path its stack pack names under `## Skin`, else the one its `## Design` section names), copied again from `${CLAUDE_PLUGIN_ROOT}/skins/{skin}/tokens.css`: it is the plugin's copy, never edited, so the skin's new values and its header reach the project.
3. **Missing keys are added, values kept:**
   - `selo.yaml`: `selo: {plugin version}` as its first line, set or replaced (a `selo-flow:` key removed); no other key invented. `services` and `fixed_ports` (3.13.0, `docs/manifest.md`) are never added here: when the project shows the need (round 1, item 5), the report proposes the lines. A `models` key (before 2.8.0) is removed: the models are the person's setting now (`rules.md`, **Subagents**); the roles it set apart from the `standard` preset are given in the report as the `env` lines for the person's `~/.claude/settings.json` (`SELO_MODELS`, `SELO_MODEL_{ROLE}`), never written there.
   - `.claude/settings.json`, merged as JSON: the template's missing `permissions` entries, an old `git * push:*` deny rule replaced by the template's `git -C * push*` and `git -c * push*` (Claude Code reads `:*` after a `*` as a literal, so the old one never matched). The marketplace: an old `selo-flow` or `webapp-factory` entry of `extraKnownMarketplaces` becomes `selo` (same source); `selo@selo` (2.x), `selo-flow@selo-flow` and `factory@webapp-factory` become `selo-flow@selo`, their values kept; `env.CLAUDE_CODE_SUBAGENT_MODEL` (before 2.8.0) is removed, an emptied `env` with it; the board's entries (`selo-flow-board@selo-flow`, `factory-board@webapp-factory`) are removed: the board is gone. Nothing else moves.
   - `.gitignore`: the lines `setup` adds (`.claude/local/`, the used packs' `gitignore` lines), each when missing.
   - Files `setup` writes that the project lacks (`.planning/ideas.md`, `.planning/technical-debt.md`, `.planning/changelog.md`, `.claude/rules/memory.md`): created from their templates.
   - The launcher's shortcut of each used pack's `## Ports` section (`react-express`: the `app` and `app:demo` scripts of the root `package.json`), each script when missing.
4. **Old names in the project's own text:** outside the tagged blocks, the instruction files (`CLAUDE.md` files, `.claude/rules/`, `docs/`) get `factory.yaml` and `selo-flow.yaml` replaced by `selo.yaml`, the prompts `/factory:{skill}` and `/selo:{skill}` (2.x) by `/selo-flow:{skill}` (a 1.0 project's `/selo-flow:{skill}` is already right), the agents `selo:reviewer` and `selo:runner` by `selo-flow:reviewer` and `selo-flow:runner`, the plugin ids `selo@selo` and `selo-ops@selo` by `selo-flow@selo` and `selo-feed@selo`, the skills renamed on the way (`init` and `factory-init` → `setup`, `implement` → `fastlane`, `grill-me` → `grill`, `test-in-browser` → `try`, also when a sentence names the skill without its prefix), and `selo-flow init` by `selo-flow setup`, nothing else; the tags `<!-- selo:begin/end -->` and the mark `selo:mockup` keep their name. Never under `.planning/`: only `from-1.0.md` touches specs and plans.
5. **Never touched:** application code (except the files `from-1.0.md` step 9 adds), `overrides.css`, memory entries, `ideas.md`, `technical-debt.md`, `changelog.md` (never filled from the git history), a component `CLAUDE.md` beyond the words of step 4 and of `from-1.0.md` step 7, and the keys and the `Demo:` line of its steps 8 and 9.

## 3. From 1.0

A 1.0 project only: `from-1.0.md`, its nine steps and what they add to the verify and the report.

## 4. Verify

Run the manifest script, as in the full setup, and fix what it reports (a 1.0 project: `from-1.0.md` adds its check).

## 5. Report and commit

What changed for the person since the project's version, from the plugin's `CHANGELOG.md` entries in between, in a few lines (a 1.0 project: `from-1.0.md` adds its map). Then one commit of the files changed, its message in a code block, on the person's yes: `chore(tooling): selo update {from} → {to}` (`{from}` is `0.x` before 1.0.0), its body the same summary, ending with `Spec: none (tooling: specs moved, no behaviour changed)`. Never push. End by telling the person to open a new session (`CLAUDE.md` files and the plugin load at its start).
