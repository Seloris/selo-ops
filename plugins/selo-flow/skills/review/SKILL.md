---
name: review
description: "Run the read-only reviewer and relay its ranked findings: on the current work, a range or files, a blueprint's work, a blueprint before it is built, or a page or domain sheet against its code. Use when the person asks to review recent work, a blueprint, or how far a page's code matches its spec."
argument-hint: "[range | files | {blueprint} | blueprint {blueprint} | {slug}] [--model {model}] [--effort {level}] [--worktree {name}]"
---

# Review

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` and `rules-ops.md` first, plus `rules-blueprint.md` for a blueprint's work or a blueprint, `rules-commits.md` for a blueprint's work, `rules-specs.md` for a page or domain sheet, `rules-lanes.md` with ` --model` or ` --effort`, `rules-worktree.md` on a branch other than `baseBranch` or with ` --worktree`, `rules-single-commit.md` for a work built with ` --single-commit`.

The prompt gives the scope, and may end with ` --model {model}`, ` --effort {level}` (`rules-lanes.md`, **A model or an effort the person asks for a review**) and ` --worktree {name}` (`rules-worktree.md`, **Choosing the checkout**; the work of a blueprint committed on its branch is reviewed there, `{baseBranch}..HEAD`):

- `/selo-flow:review`: the uncommitted changes and the last commits of this work.
- `/selo-flow:review {range or files}`.
- `/selo-flow:review {blueprint}`: a blueprint's work, as `rules-commits.md` **Where commits go** defines it, plus this work's uncommitted files (built with ` --single-commit`: the files of its Progress `· files:` lines, in a worktree its uncommitted files, `rules-single-commit.md`).
- `/selo-flow:review blueprint {blueprint}`: the blueprint itself, before it is built.
- `/selo-flow:review {slug}`: a page or a domain sheet (`home`, `web/home`, `todo`; a slug is unique across `pages/` and `domain/`): its spec against the code, and the open blueprints that touch it. A page stub (`Status: to bootstrap`) has no spec to check: say so and give `/selo-flow:setup specs {slug}`.

## Steps

1. **Open blueprints**, for a page or domain scope: the files of `.planning/blueprints/` whose header (`Pages:`, `Domain:`) or Spec delta names the slug, with `- [ ] Spec merged` and no `Legacy:` line. Note each one's name, its delta lines on the slug and its Progress.
2. **Spawn the `reviewer`** agent with the Agent tool, `model:` the manifest's `models.reviewer`, `effort:` its `efforts.reviewer` when set (with ` --model {model}`: that model, the prompt's first line `Model override: {model} (asked by the person)` when it differs; with ` --effort {level}`: that level, the line `Effort override: {level} (asked by the person)` first or right after the model's when it differs; the role settings are never written), and a caveman-voice task naming the scope: the uncommitted changes plus the commits the person names by default (ask which when it is not clear: the base branch holds every session's work); the range, files or blueprint the person gave; `blueprint {file}` for a review before the build; for a page or domain sheet, `page {slug}` with the open blueprints of step 1.
3. **Wait** for its report. Never edit code in this skill: the only file it touches is the blueprint's Progress (step 5).
4. **Relay** the findings to the person in `language.chat`, rewritten in normal prose, in the reviewer's order and with its tags and `file:line`, then its verdict line. For a page or domain sheet: the FRs and BRs that do not hold, then those in flight, then the open blueprints (name, delta lines, Progress).
5. **Record the review** when the scope was a blueprint's work (`/selo-flow:review {blueprint}`) and no finding is left, fixed or left open with the person's agreement: tick `Review` in the blueprint's Progress and propose its commit, `chore({name}): review`, the message in a code block, on the person's yes (a work built with ` --single-commit` before its one commit: `Review` ticked uncommitted, no commit). A review with findings leaves `Review` as it is: the fixes' commit ticks it. A blueprint whose `Spec merged` is ticked is never edited: say the review is clean, tick nothing.
6. **Next prompts** (`rules-ops.md`, **The next steps**: a step that builds goes through `pilot`): `/selo-flow:pilot fix {the findings to fix}` for code (`rules-ops.md`, **A prompt that fixes a review's findings**); `/selo-flow:blueprint revise {file}: {the findings' text}` for a blueprint not built yet; `/selo-flow:pilot {file}` once a blueprint's `Review` is ticked and its `Spec merged` is not; `/selo-flow:review {blueprint}` again after the fixes while its `Review` is `[ ]`. For a page or domain sheet: `/selo-flow:pilot {the gaps to fix}` for code that drifted, or a missing rule, and a free request for a spec wording (no skill). A revise prompt carries the findings' text the same way.
