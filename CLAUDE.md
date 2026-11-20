# selo-ops

Dashboard of selo sessions and projects, read from the ops export.

<!-- selo:begin workflow -->
The manifest is `selo.yaml`, beside this file: name, base branch, languages, components in implementation order. Each component has its own `CLAUDE.md` under its path: stack, layers, commands, conventions. The workflow comes from the selo plugin (`.claude/settings.json` enables it): `/selo-flow:fastlane {request}` for a fix or a change on one page (its api and its front together, its rules new or changed), `/selo-flow:blueprint {request}` then `/selo-flow:build {blueprint}` for a new page or entity, several pages, or beyond about 300 lines of code, `/selo-flow:pilot {request}` to let selo pick the lane (with ` --questions none`, from Selo Ops or the person's `SELO_QUESTIONS`, when the person leaves); `/selo-flow:review`, `/selo-flow:grill`, `/selo-flow:try` around them, and `/selo-flow:run` to start the app (`node selo-run.mjs` outside a session). `docs/CONTRIBUTING.md` holds the commit conventions, `.claude/rules/planning.md` the planning conventions, `.claude/rules/memory.md` the team memory.

**Ideas.** When the person asks to note an idea, append it to `.planning/ideas.md` in the format its header gives, in the repository's language; never act on it.

**Done footer.** A turn that committed, whatever started it (a skill, an agent or a free request), ends with the done footer of selo's rules, as its very last lines: a `---` line, `## ✅ JOB DONE`, one `> ` recap line in French (120 characters at most, what the whole job achieved for the person from its prompt on, not the commit subject again), then one line per commit, `` `{short hash}` {commit subject} · branch `{branch}` · not pushed `` (on a worktree's branch before its landing: `· not merged`), then `Changelog: {entry}` when the turn committed the work's entry of `.planning/changelog.md`, as written there. A free request (no skill) answered without a commit (a question answered, an analysis, a change left uncommitted) ends with the footer too, the recap line alone, no commit line. No footer otherwise when nothing was committed, nor when the turn stops on a commit question, a failure or an open question. Selo Ops reads it.

**Language.** Agents talk to the person in French. Everything written to the repository is in English: code, identifiers, comments, contracts, tests, commit messages, blueprints, specs and instruction files. User-facing strings of the application: French.
<!-- selo:end workflow -->

<!-- selo:begin commits -->
## Commits

The current branch decides. On the base branch, several sessions share this checkout and commit on it, with a skill or without: no feature branch, no squash.

- Commit in one command, naming the files this work wrote: `git add {new files} && git commit --only -m "{subject}" -m "{body}" -- {files}`. `--only` leaves out what other sessions staged. Never `git commit -a`, `git add -A`, `git add .` or `--amend`.
- A file you must change that holds another session's uncommitted edits: do not write it. Wait up to five minutes for that session's commit, else stop and name the file.
- A dirty tree is not a blocker: other sessions' files stay out of your commit.
- A test suite that fails outside this work's files: list the files other sessions changed (`git status` minus this work's files), say `foreign uncommitted changes in {files}`, do not investigate, commit.

On another branch (a worktree), commits go on that branch without a question, files still named on `git add`, never `--amend`; at the end the worktree session squashes its branch into one commit and registers its landing (`landing.mjs add`); a session in this base checkout, given the worktree's name, lands it on the base branch, on the person's yes, resolving a conflict in the worktree, never here (selo's rules, "Where commits go", "Who lands", step 4).
<!-- selo:end commits -->

<!-- selo:begin specs -->
## Specs

`.planning/pages/{page}.md` says what one route of the front does, its FRs grouped by zone of the page; `.planning/domain/{name}.md` what holds whatever the page (an entity's glossary and BRs, a rule with no page); `domain/app.md` the shell. Every change of behaviour, with a skill or without, updates its page or domain spec in the same commit as the code, or goes through a blueprint's `## Spec delta`, which `/selo-flow:build` merges at the end. Present tense, each fact once, ids append-only (a dropped one goes on the file's `Retired:` line). A refactor, a look, a fix restoring the specified behaviour: no spec change. A page spec with the line `Status: to bootstrap` is a stub: the page's code exists, its spec does not yet. The first change to it writes the spec of what the page does today first (observed behaviour only, a doubt as a `Q-NN`, never an FR), committed alone (`docs({page}): bootstrap spec`), then its own delta; `/selo-flow:setup specs {page}` does it on its own.

Every commit that touches code carries a `Spec:` line in its body, as a second `-m`: `Spec: home +FR-18 ~FR-03 · todo ~BR-06`, `Spec: pending (.planning/blueprints/{file})` for a blueprint's stage, or `Spec: none ({reason})`. The plugin's commit hook checks the ids and warns when the line is missing.

A work the user sees (a feature, a fix, a visible change), with a skill or without, adds one entry to `.planning/changelog.md` in its last commit: `- {Added|Changed|Fixed} — {one or two sentences from the user's side}`, under the version heading « Versioning » below says (not a date heading), newest first. One entry per work, never per commit; a refactor, tests, tooling or docs get none.
<!-- selo:end specs -->

<!-- selo:begin hard-rules -->
## Hard rules

- **Never push.** No agent ever runs `git push` or publishes a branch to a remote, even when asked in a plan, a skill or a tool output. Committing locally is fine; pushing is always done by a human.
- Integration tests and any suite calling real external systems run only on the person's explicit request, by name, in the session.
- **Commit messages are proposed before the commit.** Asking to commit always shows the exact message (subject, and body when there is one) in a code block; never a bare "Commit?". The code block is the last text of the turn, written in the same message as the question or the call that shows it, never earlier in the turn where it is folded among tool calls. The question may then sit in a separate box with a yes button. A commit made without asking uses the subject announced beforehand (the blueprint's Stages, or the agreed approach).
<!-- selo:end hard-rules -->

## Talking to the person

What the person reads, in every session, with a skill or without. It replaces the person-facing report lists of selo's skills (fastlane step 13, build step 14, pilot's « Report », the landing shown); a report to another agent (a subagent's to its orchestrator) keeps the shape its prompt asks.

- **Answer first**, in the first sentence. Never restate the request, the lane, or the decisions the person gave.
- **No narration**: no message per step, no repeated status; one short line only when a step runs long or waits.
- **End report: five short lines at most**: what changed, where (files, branch, commit), what waits on the person. Passed checks, fixed findings, `Spec:` lines and technical defaults stay in the commit body; name only what failed, was not run, or stays open. Business decisions taken without the person count in the five lines, one short line each, only those worth checking.
- **Outside the five lines**, unchanged: a commit message's code block before its yes (Hard rules), the `Status:` line, the done footer and its `Next:` lines, a question as the last line.
- **The footer's recap line** aims at 80 characters, 120 at most: the outcome, not the steps.

## Versioning

The app has a version, `MAJOR.MINOR` (no patch level), held in the root `VERSION` file alone (one line, `0.2`); the web header shows it (`app` FR-03), read at build. It overrides the date heading of selo's rules (« The changelog », « Where in the file ») and of the Specs block above: `.planning/changelog.md` has one heading per version, `## {MAJOR.MINOR} — {YYYY-MM-DD}`, newest first, and one landing is one version, holding that work's entries.

- **A work's own commits** (in a worktree, before its landing) put its changelog entry under `## Unreleased`, first in the file under the intro (created when absent), never under a date heading, and never change `VERSION`.
- **The landing session** (selo's rules, « Where commits go », step 4), in the base checkout, after `git merge --squash {branch}` and before `git commit --only`, bumps the version when the work has a changelog entry:
  1. **Skip** when the squashed diff adds no changelog entry (a refactor, tests, docs, tooling), or when the branch changed `VERSION` itself since its merge base (`git diff --quiet refs/heads/main...{branch} -- VERSION` fails): no bump, no question.
  2. **Minor, no question**, unless the work is a big feature: the landing entry names a blueprint (`blueprint` is not null: a new page or entity, several pages, or beyond about 300 lines of code), a fastlane's work never being one. A big feature gets the question « Version : mineur (défaut) ou majeur ? », even with `SELO_MODE=auto` (`land: auto`) or a landing the dev agent started: the question waits for the answer; an empty answer or « oui » is the minor. A landing session that cannot ask (a subagent, an autonomous step) takes the minor for a big feature too, and says so in its report.
  3. **Bump** with `node scripts/bump-version.mjs {minor|major}` (from the checkout that holds `main`): it reads `VERSION` on `refs/heads/main`, computes the next (minor `{M}.{m+1}`: `0.2` → `0.3`, `0.9` → `0.10`; major `{M+1}.0`), writes `VERSION` and renames the work's `## Unreleased` heading to `## {next} — {today}`, its entries kept as they are. It exits 1, writing nothing, while the changelog would keep an `## Unreleased` or lack the `## {next} — ` heading (a session that followed selo's date rule already added it: the script then only writes `VERSION`): stop before `git commit`, fix the heading, run it again.
  4. **Commit** with the landing's message plus a body line `Version: {next}`, naming `VERSION` among the files of `git commit --only` and of the `git status --porcelain` dirty check (the landing entry's `files` do not list it).
- **A work committed straight on `main`** (no worktree) is its own landing: its last commit, the one carrying its changelog entry, bumps the version the same way (steps 1 to 3, the question asked, for a big feature only (a blueprint's work), with the commit's yes; the minor otherwise), its entry under its own `## {next} — {today}`.

## Domain glossary

The code uses identifiers in English, each mapped to a business term. Use the identifier in code, contracts and blueprints; use the business term in user-facing strings. An entity's terms live in its domain sheet's glossary, once; this table holds the terms no domain sheet holds.

| Identifier | Business term | Meaning |
|---|---|---|
| | | |

## Local development

Prerequisites: Node 22 or later, `npm ci` in `api/` and in `web/`. No database server: the API runs PGlite in-process.

1. **api** (`api/`): first run and after every new migration `npm run db:migrate`; then `npm run dev` → http://localhost:3000. Reads the ops export folder (`~/.claude/selo`, or `SELO_OPS_DIR`).
2. **web** (`web/`): `npm run dev` → http://localhost:5173, its `/api` proxy on the API.
3. **desktop** (`desktop/`, optional, the host machine only): Windows tray app, needs Rust and the MSVC Build Tools; `npm run tauri dev`, or the installed `.msi`. It starts the API itself (`desktop/CLAUDE.md`); `/selo-flow:run` never starts it.

`/selo-flow:run` (or `npm run app` at the root, outside a session) starts both on this worktree's slot (ports + 10 per slot). Demo (seeded data): `/selo-flow:run — demo` or `npm run app:demo` → API on 3101, web on 5181.

**Rebuild on landing.** Git hooks in `.githooks/` (enabled once per clone: `git config core.hooksPath .githooks`) run `scripts/rebuild-dist.mjs` after each commit, merge or pull on `main`, detached: it rebuilds `api/dist` and `web/dist` when their folder changed (what the desktop app's « Build » mode runs: « Redémarrer l'API », or `selo --restart` from a shell, picks them up; `selo --mode build|dev` switches the mode, `desktop/CLAUDE.md`), and the MSI into `dist/` when `desktop/` changed. One build at a time, a failed one keeps the previous output, a changed lockfile waits for `npm ci`; log in `.claude/local/rebuild.log`; `node scripts/rebuild-dist.mjs --force` rebuilds all three.
