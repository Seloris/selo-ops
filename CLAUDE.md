# selo-ops

Dashboard of selo sessions and projects, read from the ops export.

<!-- selo:begin workflow -->
The manifest is `selo.yaml`, beside this file: name, base branch, languages, components in implementation order. Each component has its own `CLAUDE.md` under its path: stack, layers, commands, conventions. The workflow comes from the selo plugin (`.claude/settings.json` enables it): `/selo-flow:fastlane {request}` for a fix or a change on one page (its api and its front together, its rules new or changed), `/selo-flow:blueprint {request}` then `/selo-flow:build {blueprint}` for a new page or entity, several pages, or beyond about 300 lines of code, `/selo-flow:pilot {request}` to let selo pick the lane (with ` --questions none`, from Selo Ops or the person's `SELO_QUESTIONS`, when the person leaves); `/selo-flow:review`, `/selo-flow:grill`, `/selo-flow:try` around them, and `/selo-flow:run` to start the app (`node selo-run.mjs` outside a session). `docs/CONTRIBUTING.md` holds the commit conventions, `.claude/rules/planning.md` the planning conventions, `.claude/rules/memory.md` the team memory.

**Ideas.** When the person asks to note an idea, append it to `.planning/ideas.md` in the format its header gives, in the repository's language; never act on it.

**Done footer.** A turn that committed, whatever started it (a skill, an agent or a free request), ends with the done footer of selo's rules, as its very last lines: a `---` line, `## ✅ JOB DONE`, one `> ` recap line in French (120 characters at most, what the whole job achieved for the person from its prompt on, not the commit subject again), then one line per commit, `` `{short hash}` {commit subject} · branch `{branch}` · not pushed `` (on a worktree's branch before its landing: `· not merged`), then `Changelog: {entry}` when the turn committed the work's entry of `.planning/changelog.md`, as written there. A free request (no skill) answered without a commit (a question answered, an analysis, a change left uncommitted) ends with the footer too, the recap line alone, no commit line. No footer otherwise when nothing was committed, nor when the turn stops on a commit question, a failure or an open question. While a skill's work is paused in this session (a mockup loop, a pending question, a commit question, a blueprint waiting for its yes), a turn answering a side question never ends with the footer: it ends with the paused work's `Status:` line, and its open question again when it still waits; the footer comes only when the work itself ends. Selo Ops reads it.

**Language.** Agents talk to the person in French. Everything written to the repository is in English: code, identifiers, comments, contracts, tests, commit messages, blueprints, specs and instruction files. User-facing strings of the application: French.
<!-- selo:end workflow -->

**The selo plugins** (`plugins/`, the marketplace `.claude-plugin/`, `scripts/plugin-version.mjs`): `.claude/rules/plugin.md`, read before changing them.

<!-- selo:begin commits -->
## Commits

The current branch decides. On the base branch, several sessions share this checkout and commit on it, with a skill or without: no feature branch, no squash.

- Commit in one command, naming the files this work wrote: `git add {new files} && git commit --only -m "{subject}" -m "{body}" -- {files}`. `--only` leaves out what other sessions staged. Never `git commit -a`, `git add -A`, `git add .` or `--amend`.
- A file you must change that holds another session's uncommitted edits: do not write it. Wait up to five minutes for that session's commit, else stop and name the file.
- A dirty tree is not a blocker: other sessions' files stay out of your commit.
- A test suite that fails outside this work's files: list the files other sessions changed (`git status` minus this work's files), say `foreign uncommitted changes in {files}`, do not investigate, commit.

On another branch (a worktree), commits go on that branch without a question, files still named on `git add`, never `--amend`; at the end the worktree session squashes its branch into one commit and registers its landing (`landing.mjs add`); a session in this base checkout, given the worktree's name, lands it on the base branch, on the person's yes, resolving a conflict in the worktree through `landing.mjs resync` and `spec-check --renumber`, never here (selo's rules, "Where commits go", "Who lands", step 4).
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

The done footer's recap line aims at 80 characters, 120 at most: the outcome, not the steps.

## Versioning

This section overrides the date heading of selo's rules (« The changelog », « Where in the file ») and the Specs block above (its heading and, for a worktree's work, its file): `.planning/changelog.md` has one heading per version, `## {MAJOR.MINOR} — {YYYY-MM-DD}`, newest first, and one landing is one version, holding that work's entries. It also overrides the language of the Specs block and of selo's rules for the changelog: every entry, in `changelog.md` and in a fragment, is written in French, its kind « Ajouté », « Modifié » or « Corrigé » (`- {Ajouté|Modifié|Corrigé} — {one or two sentences in French from the user's side}`), and the footer's `Changelog:` line gives it as written; entries written before with `Added`, `Changed` or `Fixed` still read (`project` BR-12).

Read `.claude/rules/versioning.md` (the `VERSION` file, a worktree's fragment `.planning/changelog.d/{worktree}.md`, the bump of a commit on `main`, a landing's own steps) before writing a changelog entry, changing `VERSION` or landing.

## Landing

The Commits block's « on the person's yes », for a landing, has three standing yeses: ` --yes` on the landing request Selo Ops sends (the person's click); the project's « Merge » on « Seul quand rien n'attend », Selo Ops itself landing each « Prêt » entry of the project (`settings` BR-30, `dev-agent` BR-17); the person's `SELO_MERGE=auto` (or a `SELO_MODE=auto` not yet converted, `settings` BR-28). Anything else asks.

## Domain glossary

The code uses identifiers in English, each mapped to a business term. Use the identifier in code, contracts and blueprints; use the business term in user-facing strings. An entity's terms live in its domain sheet's glossary, once; this table holds the terms no domain sheet holds.

| Identifier | Business term | Meaning |
|---|---|---|
| | | |

## Local development

Prerequisites: Node 22 or later, `npm ci` in `api/` and in `web/`. No database server: the API runs PGlite in-process.

`/selo-flow:run` (or `npm run app` at the root, outside a session) starts the api, then the web, on this worktree's slot (http://localhost:3000 and http://localhost:5173 on slot 0, ports + 10 per slot); each component's « Local run » says the rest. Demo (seeded data): `/selo-flow:run demo` or `npm run app:demo` → API on 3101, web on 5181.

The desktop app (`desktop/`, optional, the host machine only, `desktop/CLAUDE.md`) reserves ports 3900, 3901 and 3902 (`desktop` BR-03, BR-04): no slot, demo or test suite ever uses them. The live Selo Ops that agents call is http://127.0.0.1:3900 (« Build » only): an API gives agents its own (`PORT`). It shares `api/.data/pglite` with the main checkout's dev run, so there the dev API refuses to start while the desktop app runs (the data folder's lock, `api/CLAUDE.md`): work in a worktree.

**Rebuild on landing**: `.claude/rules/rebuild-on-landing.md` (the git hooks that rebuild `api/dist`, `web/dist` and the MSI on `main`, and a landing's hold): read it before a landing or a change to the hooks or the rebuild script.
