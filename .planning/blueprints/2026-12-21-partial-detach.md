# Partial detach: a detached project whose `.planning/` stays in the project, released with the vault home

Pages: none · Domain: `project` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`

#289, for Kookiz: its team versions its own specs, blueprints, mockups and changelog in `.planning/`, with `Spec:` lines, and works with Copilot; only selo's manifest and instructions must leave the repository. The vault home (`companion-vault`) was never released: installed selo-flow 3.23.0 lacks it. One release publishes both.

## Spec delta
- project + BR-41 — A detached project whose manifest says `planning: project` keeps its `.planning/` (page and domain sheets, blueprints, mockups, the changelog and its fragments, ideas) at its checkout's root, tracked in the project's repository and carried by its branches: selo's skills, `spec-check` and Selo Ops read and write it there, the project's commits carry their `Spec:` line and the work's changelog entry, and its selo home holds only selo's own files (`selo.yaml`, the home's `CLAUDE.md`, the components' instructions, its rules, `VERSION`, the launcher), so that a team versioning its own specs keeps them where it reads them; a manifest without the key, or with `planning: home`, keeps every selo file in the home (BR-21).
- project ~ BR-21 — « …is read and written at the same path under that checkout's selo home, and every git read of those files runs in the companion… » → « …is read and written at the same path under that checkout's selo home (`.planning/…` aside under BR-41), and every git read of those files runs in the companion… »
- project ~ BR-22 — « In a detached project, the commit that adds or rewrites a changelog entry is the companion repository's; » → « In a detached project whose `.planning/` lies in its selo home (BR-41), the commit that adds or rewrites a changelog entry is the companion repository's; »
- project ~ BR-23 — « …and one commit of the project, in the team's convention, removes them, its history before left as it is; » → « …and one commit of the project, in the team's convention, removes them (under BR-41, only `selo.yaml`, the tracked `VERSION` and launcher, and the selo block of each component's `CLAUDE.md` move, `.planning/`, the root `CLAUDE.md` and `.claude/rules/` staying as they are), its history before left as it is; »
- project + Non-goal: « Choosing BR-41's mode from « Ajouter un projet » (BR-31): the person converts with `/selo-flow:setup detached --planning project`. »

## Business decisions
- The setting → `planning: project` in `selo.yaml` (values `home`, the default, and `project`): it names the whole `.planning/` folder, not only the specs; absent = today's full detach.
- What stays in the home → `selo.yaml`, the home `CLAUDE.md`, `components/{name}.md`, `rules/`, `VERSION`, `selo-run.mjs`, selo's state; everything under `.planning/` (ideas and technical debt included) is the project's.
- Project commits in this mode → subject in the team's convention, `Spec:` line kept (the team's own), never a `Code:` line; the landing's project squash keeps its `Spec:` line and changelog fragment.
- Conversion in this mode → moves `selo.yaml` (tracked or only excluded, as Kookiz's) and the ```` ```component ```` blocks of the tracked components' `CLAUDE.md` (cut from them in one project commit); `.planning/`, the root `CLAUDE.md`, `.claude/rules/`, `.claude/settings.json` untouched.
- Release → selo-flow 3.23.0 → 3.24.0 and selo-feed 3.13.0 → 3.14.0, one release covering `companion-vault`, `plugin-versions` (selo-feed's pending fragment) and this work.

## Technical defaults
- `manifest.mjs` resolves `planning` (the folder holding `.planning/`: the root, or the home) and gives it in its JSON; `planning: project` on an attached project, or another value, is a warning, ignored. selo-feed's copies of `manifest.mjs`, `spec-check.mjs` and the commit hook stay byte-identical (`shared.test.mjs`).
- `spec-check` reads sheets, blueprints and worktrees under the root's `.planning/` in this mode; `--merge` gives root paths, `--renumber` takes them.
- Commit hook, a project commit in this mode → root `.planning/**` and a `Spec:` line allowed, spec ids checked as attached; `selo.yaml`, `VERSION`, `selo-run.mjs`, `.selo/` and a `Code:` line still refused; a companion commit staging `.planning/` refused.
- `landing.mjs` → `add` reads the fragment from the project branch, the companion entry none when its branch adds nothing; `land` keeps the project body's `Spec:` line; `resync`/`prune` unchanged otherwise.
- Setup → ` --planning project` on `/selo-flow:setup detached` (argument-hint updated); no `/.planning/` exclude line in this mode; `templates/detached.md` gets the mode's sentence; `instructions.mjs` says where `.planning/` lies. Rules: `rules.md` « A detached project », `rules-worktree.md`, `rules-landing.md`, `docs/manifest.md`.
- selo-feed export → sheets, blueprints, mockups and their git state read from the root in this mode.
- api → `projects.home.ts` reads `planning` from the home's `selo.yaml` (as `base_branch`, BR-15); `seloPath` sends `.planning/…` to the root, the Journal reads the changelog in the project's repository with no `Code:` mapping, `HOME_NOTE` names the mode. Contract unchanged, no web change.
- Release stage by hand (plugins have no `land` hook here): `plugins/selo-flow/changelog.d/partial-detach.md` and selo-feed's (`minor:`, `{version}` placeholder), then `node scripts/plugin-version.mjs plugins/{plugin} plugins/{plugin}/changelog.d/*.md` for each; `marketplace.json` untouched (no version field, descriptions unchanged).

### Decided during build
- The manifest's `planning` → the absolute folder holding `.planning/` (equal to `root` or `home`), and `findPlanning(dir)` exported for scripts (spec-check, the hook, instructions) (one reader, like `findHome`).
- A project commit under `planning: project` without a `Spec:` line → warned, as attached (the team keeps its `Spec:` line; the hook only warns).
- selo-feed's copies of `manifest.mjs`, `spec-check.mjs`, `commit-hook.mjs` → copied in stage 1 (`shared.test.mjs`: same change as the source).
- Setup ` --planning project` on a new project → `.planning/` templates written at the root when missing, committed in the project (« Team commits », `Spec: none (tooling)`) after the companion's commit (nothing else writes them).
- Conversion under ` --planning project` → `{home}/CLAUDE.md` is the detached block alone (the root `CLAUDE.md` stays the team's); a component `CLAUDE.md` holding only its block is deleted; an untracked `selo.yaml` removed with `rm` (`.claude/settings.json` and `docs/CONTRIBUTING.md` left as they are, the team keeping its conventions; `VERSION` and `selo-run.mjs` move when tracked, the launcher else written from its template; `package.json`'s `app` scripts go with a moved `selo-run.mjs`).
- api: `planningHome(root)` (root when the home's `selo.yaml` says `planning: project`, read by a line regex as `base_branch`) routes every `.planning/…` of `seloPath`, so specs, ideas, debt, to-do, tickets and fragments follow with no change at their callers; the to-do list and tickets (Selo Ops' own `.planning/` files) are written at the root too, uncommitted, as the team's `.planning/` holds them.
- selo-feed's two fragments (`plugin-versions`, `partial-detach`) → two entries under the one 3.14.0; the session file's `{ "{name}": "{version}" }` shape, replaced by the version when folded, put back by hand in `CHANGELOG.md` (the script replaces every `{version}` of a fragment).
- Commit hook, the mode → read from the selo home itself (the vault's when the session is opened there; the base checkout's for a worktree without its companion, whose `.planning/` commits then pass) (review).
- Commit hook, a companion commit naming a folder that holds `.planning/` → refused for the files it takes there; removing a stray `{home}/.planning/` file passes (the home must be cleanable); `git -C {dir} add` before a commit in the same folder now counts, in every detached mode (the rules' own form was not read) (review).
- `resync --note` under `planning: project` → kept on the project's squash, whose specs and `Spec:` line it explains (review).
- Setup's rollback → one ordered procedure (untracked files copied back, tracked ones restored, the home removed last, once checked) for every detached setup (review: a partial conversion could lose `selo.yaml`).
- `setup update` on a partial project → `.planning/` at the root in a project commit; a converted home's `CLAUDE.md` gets its `detached` block only (review).

## Stages
1. selo-flow — `feat(partial-detach): selo-flow — planning: project keeps a detached project's .planning in its repository`
2. selo-feed — `feat(partial-detach): selo-feed — the export and the commit hook read a project-side .planning`
3. api — `feat(partial-detach): api — a detached project's project-side specs and changelog read from its checkout`
4. release — `tools(partial-detach): release — selo-flow 3.24.0 and selo-feed 3.14.0, vault home and partial detach`

## Tests
- selo-flow: manifest `planning` (default, `project`, bad value, attached warning); `spec-check` next ids, `--merge` and `--renumber` on root sheets of a partial fixture; commit hook: partial project commit with root `.planning/` and `Spec:` passes and its ids are checked, `selo.yaml` and `Code:` refused, companion commit with `.planning/` refused; `landing.mjs add`/`land` with a project-side fragment and no companion change; setup conversion steps are prose (no test); full-detach fixtures unchanged.
- selo-feed: export of a partial project (sheets, blueprints, mockup state from the root); full detach and attached unchanged.
- api: a partial project's specs, blueprints and Journal read from the checkout; full detach unchanged.
- release: `plugin-version.mjs` output checked (versions 3.24.0 and 3.14.0, fragments removed).

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [x] Stage 4 — release
- [x] Review
- [-] Browser test: not run (no front change)
- [x] Spec merged
