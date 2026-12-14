---
description: "The selo plugins of this repository (selo-flow, selo-feed), their marketplace and their version script. Use before changing a file under plugins/, the marketplace or scripts/plugin-version.mjs."
paths:
  - "plugins/**"
  - ".claude-plugin/**"
  - "scripts/plugin-version.mjs"
  - "scripts/plugin-version.test.mjs"
---

# The selo plugins

`plugins/selo-flow/` (the workflow) and `plugins/selo-feed/` (the ops export) are the selo plugins, `.claude-plugin/marketplace.json` their marketplace (`selo`), copied from webapp-factory (`c08029a`). Each is a component of `selo.yaml`; its `CLAUDE.md` gives its commands, run in its folder.

- **The plugin stays stack-agnostic:** the words of a specific stack (`dotnet`, `nx`, `swagger`, `angular`…) belong to `plugins/selo-flow/stacks/` and to the projects. Useful to two projects or more: the plugin; specific to one project: that project. A rule of the process changes with the case that motivated it, and the plugin's `CHANGELOG.md` says why.
- **A plugin's version has one owner: `scripts/plugin-version.mjs`.** A work never edits `version` in a plugin's `.claude-plugin/plugin.json` nor its `CHANGELOG.md` itself: it writes its fragment `plugins/{plugin}/changelog.d/{worktree}.md` (first line `{major|minor|patch}: {title}`, then the entry's body; `{version}` stands for the version). In a worktree, the landing bumps: the plugin's `land` command folds the work's fragment into its `CHANGELOG.md` under the next version, inside the work's squash commit, so two worktrees never take the same version. The command is the one `main` holds before the squash: a work that changes it bumps by hand in its worktree before its squash. On `main`, the fragment is named after the work (`changelog.d/{name}.md`); run `node scripts/plugin-version.mjs plugins/{plugin} plugins/{plugin}/changelog.d/{name}.md` before the commit, naming your own fragment only, and the commit carries the files it prints.
- **Two versions side by side:** `VERSION` and `.planning/changelog.d/` are the app's (root `CLAUDE.md`, « Versioning »); a plugin's version and its `changelog.d/` are its own. A plugin change writes no app fragment, an app change no plugin fragment.
- **Shared scripts:** `plugins/selo-feed/scripts/` `manifest.mjs`, `spec-check.mjs`, `commit-hook.mjs` and `slots.mjs` are byte-identical copies of selo-flow's: a change to one of them in selo-flow copies it over in the same commit and writes a fragment for both plugins (`selo-feed`'s `tests/shared.test.mjs` fails otherwise).
- **Reference in sync:** `plugins/selo-flow/reference/rules.md` and its topic files, `docs/cheatsheet.md` and `docs/manifest.md` are kept in sync with the skills: every behaviour described there exists in a skill, and the reverse, changed in the same commit. A new script gets its tests in the same change.
- **Skills:** a skill reads `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` first (its first line also names the topic files its options or branch need) and the manifest through `scripts/manifest.mjs`; it never parses `selo.yaml` itself. Skills, agents and commands reload on save; `plugin.json`, MCP servers and `CLAUDE.md` files need a new session.
- **selo-feed's hooks module** (the recap band and pane, `tests/*.test.tsx`): its tests run with `claude plugin test .` in `plugins/selo-feed`, outside the component's `test` command.
- **The marketplace is a live folder:** `selo` points at a folder, today webapp-factory's main checkout, where an uncommitted change under `plugins/` is already what `claude plugin update` installs. This ends when the marketplace switches to a clean release checkout of selo-ops (never the shared main): only what that checkout holds installs.
- **Installing a change:** sessions still run the plugins from webapp-factory's marketplace. Once the marketplace `selo` points at selo-ops, after a plugin commit (or its landing) run `claude plugin update selo-flow@selo --scope project` in each project that `~/.claude/plugins/installed_plugins.json` lists for it (`selo-feed@selo --scope user` for selo-feed), then tell the person to open a new session there. Until then, no update.
