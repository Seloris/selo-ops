---
name: reflect
description: "The reflection of a work landed on its target after a blocking point: an After Action Review sheet under .planning/retros/, the notes written alone or proposed per the person's reflection setting, every change to what agents do proposed, a fixed reflection block Selo Ops reads. Sent by Selo Ops to the work's own session once its work landed; never start it unasked."
argument-hint: "{work} {blocking points}"
---

# Reflect on a work

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` first, plus `rules-worktree.md` and `rules-landing.md` on a branch other than `baseBranch`, and `rules-ops.md` for the footer. Then the manifest and the person's settings (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `reflection`).

Selo Ops sends it, as a reply to the work's own session, once the work is on its target branch and only when it met a blocking point: the session alone saw its red suites, its retries and the calls a hook refused. Never run it on a work that met none, never propose it, never in another session.

## Input

`/selo-flow:reflect {work} {blocking points}`: `{work}` the worktree's name (on `baseBranch`, the work's name: its blueprint's, or its fastlane's scope), then the blocking points Selo Ops knows, in free text (a question and how long it waited, a permission, a stop or an error, the corrections or line comments asked in its review, a conflict at its merge); a review finding left open is the session's own to add.

- `reflection: off`: say « Réflexion désactivée pour ce projet », write nothing, stop (no footer: nothing committed).
- In a worktree whose folder or branch is gone: say so, stop.

## Steps

1. **Sync.** On a worktree's branch: its target (`rules-worktree.md`, **The target branch**), then `git reset --keep refs/heads/{target}`: the work is already on its target (landed squashed), and a merge would keep the changelog fragments the landing folded on the target only, so the retro's own landing would fold them again. The branch then holds its target alone, and the retro commit nothing but the sheet and the notes. A reset that refuses (uncommitted files in the way): say so, stop. On `baseBranch` (or the target's own checkout): nothing to sync.
2. **Gather the evidence**, from this session and the repository, never from other sessions' memory:
   - **Meant:** the blueprint (its Spec delta, decisions, Stages, Tests), or the fastlane's request and approach.
   - **Happened:** the work's commits, the blueprint's `### Decided during build` and Progress, the review's findings, the blocking points Selo Ops gave, and what this session saw itself: a red suite, a build broken, a command run again, a call a hook refused. Nothing it did not see; a blocking point Selo Ops gave that this session cannot explain keeps « cause inconnue ».
   - **Earlier sheets:** one Grep of the blocking points' words over `.planning/retros/`: a blocking point seen again names the earlier sheet in its evidence, so that what comes back shows.
3. **The lessons**, at most five, each with its evidence, its one destination and its status:

   | Lesson | Destination | Under `notes` | Under `propose` |
   |---|---|---|---|
   | A project fact not obvious from the code | `.claude/rules/memory.md` (Entries) | written | proposed |
   | A test proven to fail without this work | `.claude/rules/memory.md` (Known failing tests) | written | proposed |
   | Code wrong or missing, out of the work's scope | `.planning/technical-debt.md` | written | proposed |
   | How agents work in the project: a `CLAUDE.md`, a `.claude/rules/` file, a project skill, a setting | that file | proposed | proposed |
   | How a selo step works: a skill, a rule, a script of the plugin | the plugin's file (`skills/{name}/SKILL.md`, `reference/…`) | proposed | proposed |

   A note follows its file's format (a memory entry one dated line, `.claude/rules/memory.md`; a known failing test a `- {test} — {why}` line under that file's Known failing tests end tag; a debt item, `rules/planning.md`); written alone, a memory entry past about 50 removes the stalest one the work proved wrong or obsolete, named in the sheet. A lesson that restates a rule already written is no lesson: cite the rule in the evidence. A business behaviour to change is no lesson: a proposal for the project's dev agent, scope `project`, its text the request.
4. **Write the sheet** `.planning/retros/{YYYY-MM-DD}-{work}.md` (the date from `node ${CLAUDE_PLUGIN_ROOT}/scripts/timestamp.mjs`, its first eight digits), whatever the setting, in `language.repo`:

   ````markdown
   # Retro: {work}

   Date: {YYYY-MM-DD} · Branch: `{branch}` · Target: `{target}` · Blueprint: `{file}` (or `none`)

   ## Meant
   ## Happened
   ## Why they differ
   ## Keep
   - {what worked and must stay}

   ## Improve

   | # | Lesson | Destination | Status |
   |---|---|---|---|
   | 1 | {lesson, one line} | {file} | {written|proposed} |

   ### 1. {lesson}

   Evidence: {what shows it; the earlier sheet for a blocking point that comes back}

   Change: {the section, added or replacing a quoted text}

   ```diff
   {the lines it changes}
   ```
   ````

   A section with nothing to say holds `None.`. The Status cell is the lesson's only status; Selo Ops settles the proposed ones, the sheet is never edited after its commit.
5. **Commit** the sheet and the notes written alone, and nothing else (no fragment, no code), files named on `git add`: `docs(retro): {work}`, body `Spec: none (retro)`. On a worktree's branch: squash and register as `rules-landing.md` step 3 says (`git reset --soft refs/heads/{target}`, the same one commit), then `landing.mjs add {worktree path} --base {target} --review "none — rétro, rien ne change pour l'app"`, no `--blueprint`, no `--changelog` (no step 2: no delta; no changelog entry: docs); it lands as any entry. On `baseBranch`: `rules.md` **Where commits go**, without a question.
6. **Report**, in `language.chat`: the blocking points and their causes in a few lines, what was written alone, what is proposed. Then the reflection block, then the done footer (`rules-ops.md`): its commit line (`· not merged` in a worktree), `Review: none — {reason}`, no `Changelog:` line, no `Next:` line.

## The reflection block

The report ends, right before the footer, with one fenced block ```` ```reflection ```` holding one JSON object, nothing else in the block, keys in English, texts in `language.chat`, paths and code as they are. Selo Ops reads it; a missing key or another shape is a reflection it cannot read.

```reflection
{"work": "servers-filter", "retro": ".planning/retros/2026-12-14-servers-filter.md", "commit": "3f2a91c", "blockers": [{"what": "Une question t'a attendu 38 min : « Le filtre est-il gardé par projet ? »", "cause": "La réponse était dans la fiche des serveurs ; l'agent ne l'a pas lue avant de demander."}], "done": [{"destination": "failing-test", "file": ".claude/rules/memory.md", "text": "Test des serveurs ajouté aux tests en échec connus"}], "proposals": [{"scope": "plugin", "file": "skills/fastlane/SKILL.md", "title": "Relire les fiches de la page avant toute question", "text": "Avant de poser une question, le travail relit les fiches de la page touchée.", "change": "@@ Explore @@\n+- Before any question, read the page's and its domain's sheets."}]}
```

- `blockers`: every blocking point, Selo Ops' and the session's own, `what` and `cause`.
- `done`: each note written alone, `destination` `memory`, `failing-test` or `debt`; empty under `propose`.
- `proposals`: each proposed change, `scope` `plugin` for a file of the selo plugin (its path from the plugin's root), else `project` (its path from the project's root); `text` complete enough to act on without this session; `change` the lines it would change, a unified diff. Empty when nothing is proposed.
- `commit`: the short hash of the commit of step 5 (on a worktree's branch, the squashed one).

## Rules

- Never a `.claude/rules/` file other than `memory.md`, a `CLAUDE.md`, a setting or a skill written alone, whatever the setting: proposed only.
- Never invent a blocking point, a cause or a lesson to fill the sheet.
- Never push; the landing is the landing session's (`rules-landing.md`, **Who lands**).
