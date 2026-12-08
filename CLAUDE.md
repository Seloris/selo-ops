# selo-ops

Dashboard of selo sessions and projects, read from the ops export.

<!-- selo:begin workflow -->
The manifest is `selo.yaml`, beside this file: name, base branch, languages, components in implementation order. Each component has its own `CLAUDE.md` under its path: stack, layers, commands, conventions. The workflow comes from the selo plugin (`.claude/settings.json` enables it): `/selo-flow:fastlane {request}` for a fix or a change on one page (its api and its front together, its rules new or changed), `/selo-flow:blueprint {request}` then `/selo-flow:build {blueprint}` for a new page or entity, several pages, or beyond about 300 lines of code, `/selo-flow:pilot {request}` to let selo pick the lane (with ` --questions none`, from Selo Ops or the person's `SELO_QUESTIONS`, when the person leaves); `/selo-flow:review`, `/selo-flow:grill`, `/selo-flow:try` around them, and `/selo-flow:run` to start the app (`node selo-run.mjs` outside a session). `docs/CONTRIBUTING.md` holds the commit conventions, `.claude/rules/planning.md` the planning conventions, `.claude/rules/memory.md` the team memory.

**Ideas.** When the person asks to note an idea, append it to `.planning/ideas.md` in the format its header gives, in the repository's language; never act on it.

**Done footer.** A turn that committed, whatever started it (a skill, an agent or a free request), ends with the done footer of selo's rules, as its very last lines: a `---` line, `## ✅ JOB DONE`, one `> ` recap line in French (120 characters at most, what the whole job achieved for the person from its prompt on, not the commit subject again), then one line per commit, `` `{short hash}` {commit subject} · branch `{branch}` · not pushed `` (on a worktree's branch before its landing: `· not merged`), then `Changelog: {entry}` when the turn committed the work's entry of `.planning/changelog.md`, as written there. A free request (no skill) answered without a commit (a question answered, an analysis, a change left uncommitted) ends with the footer too, the recap line alone, no commit line. No footer otherwise when nothing was committed, nor when the turn stops on a commit question, a failure or an open question. While a skill's work is paused in this session (a mockup loop, a pending question, a commit question, a blueprint waiting for its yes), a turn answering a side question never ends with the footer: it ends with the paused work's `Status:` line, and its open question again when it still waits; the footer comes only when the work itself ends. Selo Ops reads it.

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

selo-flow's end report holds as it is (its `reference/rules.md`, « End of turn », « Subagents »). This project adds only: everything the person reads is in French (« Language »), and a turn ends with the done footer above, which Selo Ops reads; its recap line aims at 80 characters, 120 at most: the outcome, not the steps.

## Versioning

The app has a version, `MAJOR.MINOR` (no patch level), held in the root `VERSION` file alone (one line, `0.2`); the web header shows it (`app` FR-03), read at build. It overrides the date heading of selo's rules (« The changelog », « Where in the file ») and the Specs block above (its heading and, for a worktree's work, its file): `.planning/changelog.md` has one heading per version, `## {MAJOR.MINOR} — {YYYY-MM-DD}`, newest first, and one landing is one version, holding that work's entries. It also overrides the language of the Specs block and of selo's rules for the changelog: every entry, in `changelog.md` and in a fragment, is written in French, its kind « Ajouté », « Modifié » or « Corrigé » (`- {Ajouté|Modifié|Corrigé} — {one or two sentences in French from the user's side}`), and the footer's `Changelog:` line gives it as written; entries written before with `Added`, `Changed` or `Fixed` still read (`project` BR-12). Session recaps (the footer's recap line, the `Status:` line) are in French too, like everything the person reads.

- **A work's own commits** (in a worktree, before its landing) write its changelog entry, same format, in its own fragment `.planning/changelog.d/{worktree}.md`, committed on its branch: entry lines only (`- {Ajouté|Modifié|Corrigé} — {text}`, one per work), blank lines allowed, nothing else. They never write `.planning/changelog.md` and never change `VERSION`. The footer's `Changelog:` line and `landing.mjs add --changelog` give that entry. A sync conflict on `changelog.md` no longer comes from the work itself; one that still occurs follows selo's rule (both entries kept).
- **The landing session** (selo's rules, « Who lands », step 4), in the base checkout, lands through selo, `/selo-flow:pilot land {worktree…}` (Selo Ops' landing request carries the yes), one worktree or a release train of several (`session` BR-56, from « Tout merger » alone) alike: each worktree squashed into its own commit by `landing.mjs land --yes`, with no bump and no `Version:` line (its fragment travels with it), oldest first; a branch that conflicts is resolved in its worktree as selo says (a business choice asked of the person, the landing waiting on the answer), squashed and registered again, then landed, the ones after it going on in the same run; what selo stops on leaves it and the ones after it for a later merge. Around it, this project's steps: first it writes `.claude/local/rebuild.hold` (« Rebuild on landing ») and notes whether an entry's `files` (`landing.mjs list`) hold `VERSION`, since the landing deletes each branch; then, once for the worktrees landed, whatever stopped the landing, it bumps the version:
  1. **Skip** when a worktree landed changed `VERSION` itself: no bump.
  2. **Minor, no question**, blueprint or not. Major only when the person asks for it, in the landing request or in the session.
  3. **Bump**, `VERSION` and `.planning/changelog.md` clean first (`git status --porcelain`, else stop and name the file), with `node scripts/bump-version.mjs` (`major` when asked; from the checkout that holds `main`): it reads `VERSION` on `refs/heads/main`, computes the next (minor `{M}.{m+1}`: `0.2` → `0.3`, `0.9` → `0.10`; major `{M+1}.0`), folds every fragment of `.planning/changelog.d/` the landings brought under a new `## {next} — {today}` heading above the newest one (first under an existing `## {next} — ` heading), deletes the fragments from disk, and writes `VERSION`; it folds every fragment present, so the base checkout runs one landing at a time. A leftover `## Unreleased` (a work branched before fragments) is dated the same way. No fragment, no `## Unreleased` and no `## {next} — ` heading: the works have no entry (a refactor, tests, docs, tooling), it prints « no changelog entry: no bump » and writes nothing. A malformed fragment (a line not an entry, or no entry): exit 1, nothing written; fix the fragment, run it again.
  4. **Commit** alone as `chore(release): {next}`, body `Version: {next}`, naming on `git commit --only` `VERSION`, `.planning/changelog.md` and every fragment folded even though the script deleted it from disk (`--only` then records its deletion; leaving it out keeps the fragment on `main`); no fragment folded, no release commit.

  Last, a failure included, it removes the hold and runs `node scripts/rebuild-dist.mjs` when `.claude/local/rebuild.pending` exists. Selo Ops counts each landing commit as its own PR, with the release's version (`project` BR-14).
- **A work committed straight on `main`** (no worktree) is its own landing: it writes no fragment, its entry goes in `.planning/changelog.md` under its own `## {next} — {today}` heading, and its last commit, the one carrying that entry, runs steps 1 to 3 (minor, `major` when the person asks) and names `VERSION` in its `git commit --only`.

## Domain glossary

The code uses identifiers in English, each mapped to a business term. Use the identifier in code, contracts and blueprints; use the business term in user-facing strings. An entity's terms live in its domain sheet's glossary, once; this table holds the terms no domain sheet holds.

| Identifier | Business term | Meaning |
|---|---|---|
| | | |

## Local development

Prerequisites: Node 22 or later, `npm ci` in `api/` and in `web/`. No database server: the API runs PGlite in-process.

1. **api** (`api/`): `npm run dev` → http://localhost:3000 (the server applies the pending migrations itself). Reads the ops export folder (`~/.claude/selo`, or `SELO_OPS_DIR`).
2. **web** (`web/`): `npm run dev` → http://localhost:5173, its `/api` proxy on the API.
3. **desktop** (`desktop/`, optional, the host machine only): Windows tray app, needs Rust and the MSVC Build Tools; `npm run tauri dev`, or the installed `.msi`. It starts the API itself (`desktop/CLAUDE.md`); `/selo-flow:run` never starts it. In « Build » it serves the API and the built web on **http://127.0.0.1:3900**, its reserved port (`desktop` BR-03): no slot (3000 to 3190 for the API, 5173 to 5363 for the web, 20 slots), no demo (3101 to 3291, 5181 to 5371) and no test suite ever uses it; port 3000 stays the API's dev port of slot 0. The live Selo Ops that agents call is http://127.0.0.1:3900 (« Build » only): an API gives agents its own (`PORT`). Whatever the mode, it also runs the dev web (Vite) on **http://localhost:3901**, its `/api` on the mode's API, and in « Dev » the dev API on **http://127.0.0.1:3902**, the window on the dev web (`desktop` BR-04): both reserved like 3900, outside every slot, demo and test range; 3901 is the address to publish to the phone (`tailscale serve`, `docs/phone-access.md`). The mode is switched from the tray menu, `selo --mode`, or « Réglages » in the app's window (`desktop` FR-11). It shares `api/.data/pglite` with the main checkout's dev run, so there the dev API refuses to start while the desktop app runs « Build » (the data folder's lock, `api/CLAUDE.md`): « Dev » runs its own dev API on the same folder, so work in a worktree.

`/selo-flow:run` (or `npm run app` at the root, outside a session) starts both on this worktree's slot (ports + 10 per slot). Demo (seeded data): `/selo-flow:run — demo` or `npm run app:demo` → API on 3101, web on 5181.

**Rebuild on landing.** Git hooks in `.githooks/` (enabled once per clone: `git config core.hooksPath .githooks`) run `scripts/rebuild-dist.mjs` after each commit, merge or pull on `main`, detached: it rebuilds `api/dist` and `web/dist` when their folder changed (what the desktop app's « Build » mode runs: « Redémarrer l'API », or `selo --restart` from a shell, picks them up; `selo --mode build|dev` switches the mode, `desktop/CLAUDE.md`), and the MSI into `dist/` when `desktop/` changed. While `.claude/local/rebuild.hold` exists (a landing, « Versioning »), a hook's call only writes `.claude/local/rebuild.pending` and exits, `--force` included, and a build already running stops looping on it; a hold older than 2 hours is ignored (a dead landing); the landing removes it and runs the script once at its end. One build at a time, a failed one keeps the previous output, a changed lockfile waits for `npm ci`; log in `.claude/local/rebuild.log`; `node scripts/rebuild-dist.mjs --force` rebuilds all three.
