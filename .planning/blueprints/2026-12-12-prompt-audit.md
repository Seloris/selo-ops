# Prompt audit: corrections and before / after measures (#256)

Components: `api` (prompts, tool descriptions, runner), instruction files (root, `api/`, `web/`, `.claude/rules/`), root `scripts/` · no page nor domain spec changes
Artifact: 02207872-a6fd-40b5-ad57-565f5759d0e9 (V1 then V2 published, private; https://claude.ai/artifact/1GEVTmgajXASEr6sEVPrpG)

## Business decisions
- What « on the person's yes » means for a landing → a section of `CLAUDE.md` outside the managed blocks names the standing yeses: ` --yes` on the landing request Selo Ops sends (the person's click), « Merge automatique » on (the dev agent lands its « Prêt » entries by itself, `settings` BR-21, `dev-agent` BR-17), the person's `SELO_MODE=auto`; anything else asks (the behaviour is unchanged)
- Real-model sample → 8 invented notes for the intake and 8 invented to-dos for the estimate, 3 runs each, so 24 runs per measure and per phase (small on purpose: the page says so, and that 0 out of 24 only rules out a rate above about 12 %)
- Changelog → no entry (nothing the person sees changes)
- The orchestrator's « no project work yourself » → said once in the first prompt (its opening paragraph), kept in the reminders re-sent after a compaction

## Technical defaults
- Spec delta → none: no FR or BR changes; every commit `Spec: none (…)`. A sweep finding that would change behaviour is reported, not made
- Audit findings checked → 1: file git-ignored, not tracked, left alone. 2, 3: confirmed. 4: confirmed, the queue still drops a stored `land` or `train` event (`isLandEvent` in the queue's schema). 5: confirmed, but the audit's `hand_off` text is wrong (stage 3). 6: confirmed and possible (stage 4). Flagged skills `drizzle-migrations` and `write-api-tests`: they exist in the plugin's `react-express` stack pack, references kept. Demo command: `demo` is a plain word, so only web's `— demo` is wrong
- CLI structured output, tried on claude 2.1.346 → `--json-schema {schema}` works with `--tools ""` and with Read on an image; the object comes in the JSON output's `structured_output` (also as text in `result`); a schema holding zod's `$schema` key is refused (exit 1), so that key is dropped; a model that cannot satisfy the schema ends `subtype: success`, exit 0, prose in `result`, no `structured_output`: that is an unreadable answer; one more turn per run
- Script → `scripts/prompt-measure.mjs`, run from `api/` as `npx tsx ../scripts/prompt-measure.mjs before|after|html` (tried: it imports the API's TypeScript as it is; zod, for the tools' schemas, through `createRequire` on `api/package.json`); no new package, nothing under `api/src` written for it
- Same path before and after → the measures go through `createTicketService(…).suggest` and `createTodoService(…).add` then `list` until `isEstimating` is false, with stub dependencies, a temporary folder as the project's root, and `createClaudeRunner` built as `server.ts` builds it (Haiku, no tool): the script needs no change when stage 4 changes the functions under them
- Raw figures → the runner's `spawn` parameter wraps Node's and keeps a copy of stdout: duration and tokens are the CLI's own `duration_ms` and `modelUsage`, « non mesuré » when absent, never the runner's elapsed time
- Rate → unreadable (the run succeeded, no suggestion or no size came out) apart from failed (CLI error, timeout), both out of all runs; runs one at a time
- Tokens of a text → characters / 4 rounded up, an estimate good for comparing two versions only, said on the page; characters counted with CRLF read as LF, whole file, frontmatter included
- Fixed context of a session → always loaded: root `CLAUDE.md`, the component's `CLAUDE.md`, the rules with no `paths:` (today `memory.md` alone); conditional, listed and summed apart: the rules whose `paths:` globs match a tracked file of the component's folder. Left out and said: Claude Code's own prompt, the person's files, the plugins
- Stale reference → a mechanical rule over the instruction files, the two first prompts and the tool descriptions: a code span that is a path (letters, digits, `_.@-` and `/` only, with a `/` or a known extension) matching, by its end, no tracked file or folder of this repository or of the selo plugin, and no git-ignored path; a `/selo-flow:{skill}` or « the `x` skill » with no such skill in the plugin's `skills/` or `stacks/*/skills/`; a `/selo-flow:run` followed by a word that is no component, `all`, `demo`, `stop` or option; an `npm run {script}` in no `package.json`. False hits (example names, files of Claude Code) go in an `ignored` list with a reason, frozen in stage 1
- Files → `scripts/prompt-measure.fixtures.json` (notes, to-dos, `ignored`), `.planning/blueprints/assets/prompt-audit-before.json`, `…-after.json`, `….html`
- Off limits, worktree `archive-done-after-restart` (#255) → `api/CLAUDE.md`'s « Setup » row of « API tests », `sessions.service.ts`, `push.service.ts`, `app.ts`, `session` BR-01 and BR-40, `sessions.parents.routes.test.ts`, the `createApp` call and the returned object of `api/test/setup.ts`, and any sentence on archiving done children
- Managed blocks (between `selo:begin` and `selo:end`: `CLAUDE.md` workflow, commits, specs, hard-rules; `memory.md` memory, known-failing-tests; `docs/CONTRIBUTING.md`) → never edited; a fault found there goes to the stage's report, for webapp-factory. Already known: the commits block's « on the person's yes » names no standing yes

### Decided during build
- Stale rule, the spans it skips → a span opening with `/` is a route or a slash command, and a fenced block is not read (both held only false hits); the dev agent's prompt is read without the orchestrator's text it opens with, so that nothing counts twice
- `ignored` → frozen with 13 entries, each with its reason: files Claude Code or the selo export write outside the repository, files Selo Ops writes in a project, example names, one media type
- A third command, `static` → prints the part with no model run and writes nothing (stage 7 may have to replay that part of `before`)
- A cut measure → each run is saved as it ends in the OS temp folder, under the phase and the commit, and the next start goes on from there; the final JSON is written once and never overwritten, `after` included
- Each run also keeps the type or the size it gave → a correction that keeps answers readable but changes them would otherwise be invisible; the page shows it and judges nothing
- Page width → no sideways scroll from 360 px (the orchestrator's design brief, narrower than the 400 px above)
- `across-features.md` layout → one `##` per reading feature, the source feature as a bold label; a bare id takes the last sheet named before it
- Stage 3, the shapes that stay → `launch_child` (its title, name, `isAutoMode` true and `touches` rules), `reply_child` and `answer_wait`: `sessions.parents.routes.test.ts`, off limits (#255), asserts them word for word; the others go, their values that carry a rule said in words
- `research_ticket`'s description → refused with its reason while the earlier research takes no reply for now, a new research only when the ticket has none or that one is gone (`ticket` BR-10, `deepen`), not « else a new one » as stage 3 above says
- `ask_research`'s 2000 characters → in the description and the schema only, no longer in the first prompt
- `chain_after`'s `childId` → still named in the prompt: its schema requires neither `childId` nor `afterSessionId`
- The schema → on each run (`RunInput.jsonSchema`), not on the runner: the intake and the estimate share one; `createClaudeRunner`'s signature and its `spawn` do not move
- No structured output → an unreadable answer; the text in `answer` is never parsed in its place
- The intake's shape line → what it alone said (the reason in one sentence, the title on one line of 80 characters at most) is kept in words
- The resume file of a cut measure → keyed by the phase, the commit and a hash of the uncommitted changes (the API's new files and the fixtures included), so that two versions of the code never mix
- The script changed after `before` → its labels, texts, resume file's name and page only, no figure: the static part of `before` is not replayed
- Component's `CLAUDE.md` → counted with the root's, said on the page as loaded once the session opens a file of its folder
- Tool descriptions → one test holds that each tool whose argument shape left the prompt names every argument; `land` names `worktrees`; `afterSessionId` (the earlier name of `childId`) stays out
- Missing dev agent and `agent_disabled` → in `hand_off`'s description alone, no longer in the first prompt
- Duration and tokens, before / after → the after median against the middle half of the before runs, plus the number of texts whose own median rose, added once the figures were read: the first test alone hid a rise on 8 texts out of 8
- Result of the structured output → no gain shown (0 unreadable out of 24 before and after, for each measure), longer and dearer runs; kept as built, the person decides

## Stages
1. tooling — `tools(prompt-audit): tooling — replayable measure script, before figures and page`
   - On the unmodified code. The script's static part: size of each instruction file (the four `CLAUDE.md`, `.claude/rules/**`), fixed context of an api and a web session, `devAgentInstructionsOf` and `orchestratorInstructionsOf` on a fixed place (builder output alone), each tool's description and input schema with totals for the orchestrator's and the dev agent's sets, stale references (count and list). Then the real runs. JSON: phase, commit, CLI, plugin and model versions, every figure, every run (note id, outcome, duration, tokens).
   - `before` refuses to overwrite its file. Fixtures invented, in French, covering the three ticket types, one vague note, one with quotes and braces; no real note.
   - `html` renders the page from the JSON files present: « Avant » alone, then « Avant / Après / Écart ». French, one self-contained HTML document: doctype, viewport, short `<title>`, `<meta name="claude:search">` (2 to 4 sentences) right after it, inline CSS and data, readable at 400 px with no sideways scroll, light and dark by `prefers-color-scheme` and by `data-theme` on the root. Content: the finding as the title, bars for the sizes, runs with their sample size, methods, what is « non mesuré »; values escaped.
   - Node test beside the script for its pure functions (path, skill and command rule; median and rate; loaded / conditional rules). Never HTTP, never port 3900. Stop after the commit; never publish.
2. docs — `docs(prompt-audit): docs — landing cases, one demo command, versioning and import notes`
   - `api/CLAUDE.md` last bullet: « Per-feature notes: `.claude/rules/api/*.md`, one file per feature, each loaded with the files it covers; read the one of the feature you change. », its next sentence kept.
   - `versioning.md`: the conflict sentence becomes « A work never conflicts on `changelog.md` by itself, since it writes only its fragment; a sync conflict on that file follows selo's rule (both entries kept). »; the example `0.2` becomes `{MAJOR.MINOR}`.
   - `agents.md`: « migration 0037 deleted … and » goes, « the queue drops a stored `land` or `train` event unsent » stays.
   - `CLAUDE.md`: a « Landing » section after « Versioning », outside the managed blocks, opening with what it clarifies (the Commits block's « on the person's yes »), then the Business decision's cases.
   - `web/CLAUDE.md`: `/selo-flow:run — demo` becomes `/selo-flow:run demo`; no other form changes.
   - `across-features.md`: its one sentence becomes a list by reading page or feature, then by source feature. Proof that nothing is lost: the sets of code spans and of FR/BR ids are the same before and after. An import the code no longer has is stage 6's matter.
3. api — `refactor(prompt-audit): api — tool descriptions from their schemas, first prompts without repeats`
   - Descriptions, from `handOffSchema`, `askResearchSchema`, `ticketRefSchema` and the services they call. `hand_off`: `request` required; `title`, `ticketId`, `origin`, `attachments`, `launch`, `folder`, `source` optional; `originProjectId` optional in the schema, and only with it is a missing dev agent started, `agent_disabled` and `handoff_same_project` refused (without it, none recorded is `no_dev_agent`); `origin` is an idea, a bug or a to-do, a bug refused `bug_fix_elsewhere` outside its own project. `ask_research`: `text`, 2000 characters at most. `research_ticket`: `ticketId`; a reply to the ticket's earlier research while it takes one, else a new one.
   - `launches.prompt.ts`: drop the last bullet of `DEV_AGENT_RULES` (the opening paragraph says it), the reminders unchanged. Replace an `arguments {…}` shape by the tool's name and the values that carry a rule, only when the tool's schema and description hold each key and condition. Kept in words: the pilot command and its option order, `isAutoMode` true, the title and name rules, `touches`, `childId` / `runId` / `stamp` read again just before, answers keyed by the question's exact text, one reply per run, a prompt never starting with "-", `originProjectId`'s choice, `origin` only when `fixProjectId` names that project, a dev's and a bug's fiche keys, one worktree or a train, no `isQuotaOverride` unless asked. `exchangeOf`'s `read_conversation` call keeps its real values. Step numbers and the order of the rules stay: the events prompts cite them.
   - Tests first in `launches.prompt.test.ts`: each kept rule asserted in its new words. Then `handoff`, and web's `prepare` (`web/src/api/schema.d.ts` is tracked and carries the descriptions).
4. api — `refactor(prompt-audit): api — structured output for the ticket intake and the to-do estimate`
   - `questions.runner.ts`: an optional JSON schema per run (one runner serves both), passed as `--json-schema`; the result gives `structured_output` beside `answer`. Without a schema, the arguments and the result are as today.
   - `tickets.intake.ts`, `todos.estimate.ts`: the schema sent comes from the zod schema that validates (`z.toJSONSchema`, `io: "input"`, `$schema` dropped); the parsers take the structured value, the regex goes, the zod validation, rounding and title clean-up stay; a missing or invalid value is null as today (`502 suggest_failed`, no size). Prompts: « Answer with one JSON object and nothing else » and the shape line go; the meaning of each field, the type rules and « texts in French » stay.
   - Reach: `tickets.service.ts` (suggest and a ticket's estimate), `todos.service.ts`, the demo's estimator (`demo.todos.ts`, which finds the intake by the prompt's first 40 characters), the fake runs of the tests, the runner's description in `planning-files.md`.
5. api — `docs(prompt-audit): api — session prompts and the agents, tools and CLI notes checked against the code`
   - Read in full every prompt text of `sessions.orchestrators.ts`, `sessions.bugmonitor.ts`, `sessions.devagents.ts` (no behaviour change; their tests follow a changed text), then `agents.md`, `agent-tools.md`, `claude-cli.md` claim by claim: each route, file, function, setting key, error code, delay and limit looked up. Fix what is wrong, drop what only tells history, add nothing the code says plainly. The report lists each claim corrected.
6. docs — `docs(prompt-audit): docs — the other per-feature notes checked against the code`
   - The same check on `attachments.md`, `builds.md`, `dictation.md`, `git.md`, `lifeos.md`, `ops-export.md`, `planning-files.md`, `question-sheets.md`, `servers.md`, `usage.md` (each `paths:` glob still matching a file too), and `across-features.md`'s imports against `web/src/features`.
7. tooling — `tools(prompt-audit): tooling — after figures and page`
   - `after` then `html`, the script and fixtures as stage 1 left them (a bug found in the script: fix it, replay the static part of `before` on the unmodified code (`7951d856`, the corrected script copied in) in a temporary `git worktree`, say it on the page; its real runs are never replayed). A worse figure is shown as it is. Stop after the commit; the orchestrator publishes. The report gives the main figures before / after and the managed blocks' faults for webapp-factory.

## Tests
- tooling: `node --test scripts/prompt-measure.test.mjs`; the real runs belong to no suite: the person asked for them, in stages 1 and 7 only.
- api: Vitest. Stage 3: `launches.prompt.test.ts`, `agent-tools` (the three descriptions name every key of their schema). Stage 4: the runner's arguments with and without a schema, `structured_output` read, absent and malformed; both parsers on a valid, an invalid and a missing value; no `$schema` key in either schema; the suggest and estimate routes. Stage 5: the tests of the files changed. Full suite at the end.
- web: none (a generated file and instruction files); its build runs at the end.

## Progress
- [x] Stage 1 — tooling
- [x] Stage 2 — docs
- [x] Stage 3 — api
- [x] Stage 4 — api
- [x] Stage 5 — api
- [x] Stage 6 — docs
- [x] Stage 7 — tooling
- [x] Review
- [-] Browser test: not run (no front change)
- [x] Spec merged
