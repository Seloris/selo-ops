# The selo plugin moves into selo-ops

Pages: none · Domain: none · Components: `selo-flow` (new, `plugins/selo-flow`), `selo-feed` (new, `plugins/selo-feed`)

Ticket #259, part 1 of 5. The plugins `selo-flow` 3.21.0 and `selo-feed` 3.11.0, their marketplace `selo` and their version script are copied from webapp-factory at commit `c08029a`, behaviour unchanged, and declared as two components of `selo.yaml` with their tests. Sessions keep running the plugin from webapp-factory until the person switches the marketplace (below). Built in the worktree `review-expected` as a draft with parts 2 to 5: no squash, no landing registration, never pushed; the person lands it later.

## Mockup
[Section 10, « Tout dans selo-ops »: the facts, the target layout, the steps](../mockups/2026-12-13-review-expected.html#demenagement)

## Business decisions
- Copy or history? → a copy of `c08029a`'s tree, its subject citing that commit; the history stays in webapp-factory (mockup step 1: undone by one revert).
- Who uses the copy now? → nobody: the marketplace switch, the project updates and the freeze of webapp-factory are the person's steps after the landing, never stages of this work (mockup steps 4 and 5).
- Two versions side by side → `VERSION` stays the app's (0.143); each plugin keeps its own in its `plugin.json`, bumped only by `scripts/plugin-version.mjs` from the plugin's own `changelog.d/`, never from `.planning/changelog.d/`, and the reverse.

## Technical defaults
- Layout → `.claude-plugin/marketplace.json`, `plugins/selo-flow/`, `plugins/selo-feed/`, `scripts/plugin-version.mjs` and its test at the root; the three docs the plugin's code cites (`docs/revamp-2.0.0/ops-export.md`, `docs/revamp-2.0.0/ops-plugin.md`, `docs/revamp-2.2.0/proposal.md`) at the same paths, so no reference changes; `samples/`, webapp-factory's other docs and blueprints stay there.
- Manifest order → `selo-flow`, `selo-feed`, `api`, `web`, `desktop`: the plugin defines the shapes the others read, and `selo-feed`'s shared-copies test needs `selo-flow` present.
- Component commands → each plugin's `CLAUDE.md` block kept, its paths made relative to its folder (`node --test "tests/*.test.mjs"`, `claude plugin validate .`), `selo-flow`'s test adding `../../scripts/plugin-version.test.mjs` instead of `scripts/*.test.mjs` (selo-ops' own scripts' tests are not the plugin's); `land: node ../../scripts/plugin-version.mjs` unchanged, so `landing.mjs` bumps a plugin when a landed work touches it.
- webapp-factory's repository rules (version owner, stack-agnostic, byte-identical shared scripts, live-folder marketplace) → a new `.claude/rules/plugin.md` (`paths: plugins/**`), one line in the root `CLAUDE.md` pointing to it; its rule « run `claude plugin update` after a plugin commit » applies only once the marketplace points at selo-ops, said there.
- webapp-factory's `IDEAS.md` items → appended under a `## plugin` section of `.planning/ideas.md`, as written.
- Nothing else of selo-ops changes: `rebuild-dist.mjs` rebuilds only api, web and desktop (a plugin commit rebuilds nothing), `land.mjs` and `bump-version.mjs` fold only `.planning/changelog.d/`; the prompts naming webapp-factory (`launches.prompt.ts`, `sessions.bugmonitor.ts`) stay true until the switch.

### Decided during build
- Which stage carries the repository rules, the root `CLAUDE.md` line and the ideas? → stage 1, with the marketplace (they are the repository's, not selo-feed's); stage 2 adds only selo-feed, its docs and its manifest entry.
- The marketplace lists `selo-feed` before stage 2 copies it? → copied whole at stage 1, byte for byte; `claude plugin validate .` at the root passes with the folder absent.
- How is the copy made? → `git archive c08029a` of the paths, extracted here; blob hashes compared with `c08029a`'s tree.
- The plugin's `CLAUDE.md` line « the rules of the repository are in the root `CLAUDE.md` » → kept (only the component block changes); the root `CLAUDE.md` points to `.claude/rules/plugin.md`.
- selo-feed's `test` keeps the `*.test.mjs` glob → its `tests/*.test.tsx` stay out of the suite, as in webapp-factory (behaviour unchanged).
- `claude plugin validate .` in `plugins/selo-feed` passes with TS warnings on `tests/helper.test.tsx` and `tests/recap.test.tsx` → left as they are: the same warnings at `c08029a` in webapp-factory.
- The root `CLAUDE.md` line pointing to `.claude/rules/plugin.md` → right after the `selo:end workflow` tag, not inside the tagged block (review: `setup update` rewrites that block and would delete it).
- Where do selo-feed's hooks-module tests (`tests/*.test.tsx`) run now? → `claude plugin test .` in `plugins/selo-feed`, said in `.claude/rules/plugin.md` (review: webapp-factory's root `CLAUDE.md` held the command, written nowhere here).
- Which of webapp-factory's root rules does `.claude/rules/plugin.md` carry beyond the first ones? → the live-folder marketplace (and its end at the switch to the release checkout), the `land` command being the one `main` holds before the squash (a work changing it bumps by hand), and the skill conventions (`reference/rules.md` read first, the manifest only through `manifest.mjs`, a new session for `plugin.json`, MCP and `CLAUDE.md`) (review: promised by the Technical defaults).

## Stages
1. selo-flow — `tools(plugin-move): selo-flow — plugin, marketplace and version script copied from webapp-factory c08029a`
2. selo-feed — `tools(plugin-move): selo-feed — ops export plugin and its cited docs copied from webapp-factory c08029a`

## Tests
- selo-flow: its own suite and `plugin-version.test.mjs` pass from the new folder, unchanged; `claude plugin validate .` in the plugin folder and at the root (the marketplace); the manifest lists `selo-flow` with no `missingFile`; the copied tree equals `c08029a`'s, byte for byte, but the component block of its `CLAUDE.md`.
- selo-feed: its suite (`shared.test.mjs` included, against `plugins/selo-flow`), `claude plugin validate .`; same byte-for-byte check.
- api, web, desktop: none (untouched); their suites still run at the end (a `plugins/` folder must not enter their globs).

## After landing, by the person (never stages)
- Update selo-feed (user scope) and let Selo Ops rebuild before selo-flow is updated anywhere, so that the readers of a new footer line come before its writer.
- Point the marketplace `selo` at a clean checkout of selo-ops reserved for releases (never the shared main), at equal versions; then `claude plugin update` in selo-ops, ariastore, tools-factory and a new session in each (mockup step 4; unverified: that a directory marketplace accepts a worktree).
- `~/.claude/settings.json`, selo-ops' `.claude/settings.json` marketplace path, the stale `plugins/selo/` permissions of the personal `settings.local.json` files (selo-ops, tools-factory).
- Freeze webapp-factory (a word in its README, no more commits); then a fastlane updating the two prompts naming webapp-factory.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Review
- [x] Spec merged
