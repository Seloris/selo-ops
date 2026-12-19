# Rules: step-by-step development

Read with `rules.md` when the prompt has ` --step-by-step` (`pilot`, `fastlane`, `build`). The person moves forward with the session as if coding the work: the plan of files first, then one file at a time, each read, edited or commented in Selo Ops and validated before the next.

## The mode

- **Chosen at launch** for one session, never remembered, never turned on mid-way: a prompt of the session that adds ` --step-by-step` to a work already started is ignored, said in one line. « Finish without me » (**The replies**) turns it off for the rest of the work.
- **Its lanes:** a `fastlane` and a `build` write code step by step; `pilot` passes the option to the lane it runs (`pilot`'s **Step by step**). `blueprint`, `mockup`, `review`, `grill`, `try` and an orchestrator's subagents never take it: they write no code, or run without the person. ` --iterate` does not combine with it: say so and stop.
- **In the person's own session**, never a subagent: each step waits on the person, whatever ` --questions` says; the other questions keep their value.
- **What the plan covers:** the application code and its tests. The specs, the blueprint, the changelog, a handoff file and a regenerated client are written by the session as its lane says, outside the plan: they are no file to validate.

## The plan

Before any code (a build: before each stage's code, one plan per stage), the session explores as its lane says, then announces its dev plan, written as JSON in **the plan file**, `{git-common-dir}/selo/steps/{name}.json` (`git rev-parse --git-common-dir`, made absolute, forward slashes; `{name}`: the blueprint's name, a fastlane's work named like a blueprint), outside the repository:

```json
{
  "lane": "fastlane | build",
  "stage": "1 — api | null",
  "files": [
    { "n": 1, "path": "api/test/todo.routes.test.ts", "component": "api", "test": true, "kind": "new | changed",
      "line": "what it does, one sentence", "state": "validated | current | upcoming",
      "feedbacks": 0, "edited": false, "added": false }
  ],
  "reused": [ { "path": "api/src/db/schema.ts", "line": "why it is read and left unchanged" } ],
  "current": 1,
  "version": 1,
  "change": null
}
```

- **The order:** the test files first, then the code, in the order of the components' `stages` and, within a component, of its `layers`; `n` numbers the whole plan from 1.
- `current` is the file the session waits on (`null` on the plan and at the end); `version` counts its versions shown (1, then 2 after a first feedback); `feedbacks` and `edited` (the person's edits validated with it) count per file; `added` marks a file added after the plan was validated.
- `change`, on a plan change only (**The plan changes**): `{ "before": n, "reason": "…", "added": [paths], "removed": [paths], "renamed": [{ "from": "…", "to": "…" }], "files": [the new plan, as above] }`; `null` otherwise.
- The file is rewritten whole at every step, before its mark.

## A step turn

One turn per step, each ending on its mark then its `Status:` line (`rules-ops.md`, **End of turn**), never a question nor the done footer: Selo Ops reads the step from the export and asks the person itself.

- **The mark**, one Bash call once the plan file is written: `node ${CLAUDE_PLUGIN_ROOT}/scripts/ops.mjs step {plan|file|change|done} "{plan file}"` (`rules-ops.md`, **Marks**), the path always quoted: unquoted, a folder with a space drops the mark.
- **`plan`:** the plan announced, nothing written in the repository; the turn's text lists the files in their order, each with its line, then the files reused.
- **`file`:** the session writes the one file `current` names, as `rules.md` **Writing code** says, its turn saying in one or two sentences what it did; never a file the person has not reached. A test file is written red, as the lane's tests-first step says; the code that makes it pass comes with its own files.
- **`change`:** a plan change the session asks (**The plan changes**), nothing written.
- **`done`:** the last file validated: the mode ends, and the lane goes on (**The end**).

## The replies

The person's word reaches the session as a message from Selo Ops starting with `Step-by-step:`, in English, the person's text quoted. Only it moves the work on; any other message is answered aside, the turn ending on the same mark's `Status:` line again (`rules-ops.md`, **A paused work**).

- **Plan validated:** write the file the reply names, the first file not validated (`file`).
- **File {n} validated:** the file is on disk as the person left it: with their edits, keep them as they are, never rewritten (`edited: true`); asked to format, run the project's own formatter on that file alone (a component's `CLAUDE.md` names it), none when the project has none. Then write the file the reply names, the first file not validated, or `done` when none is left.
- **Feedback**, on the plan or on file {n}: a feedback on the plan is answered with the revised plan (`plan` again); on a file, the file rewritten with it, `version` + 1, `feedbacks` + 1 (`file` again). Pending edits sent with it come as a diff: apply them to the file as they are, then the feedback. A feedback that renames, removes, adds or reorders files is a refactor request: answered with the revised plan, to validate again (`plan`).
- **Plan change accepted** or **refused:** the new plan or the old one kept, then the file the session stopped before.
- **Finish without me:** the files left written without stopping, the mode off (`done`, then **The end**).

## The plan changes

- The session never changes the plan alone: a file it finds missing, useless or misnamed is asked as a plan change (`change`, its reason, the files added, removed or renamed, the new plan), before the file it would have written next.
- A validated file is read again from the plan and changed only through a feedback, or as below.
- **A failing test at the end** (the targeted tests, the full suites, a review finding) on a validated file reopens that file step by step: `current` back on it, `version` + 1, the fix proposed as its new version (`file`), never fixed alone.

## The end

Once the last file is validated (or on « Finish without me »), the session goes on as its lane does without the mode: the verification, the suites, the review, the browser test, the spec, the commits and their yeses, the done footer. A build's stage, its files validated, runs its verify and its commit, then the next stage's plan. Commits are never one per file.
