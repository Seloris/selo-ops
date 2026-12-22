# Rules: the guided review

Read with `rules.md` when the prompt has ` --guided-review` (`pilot`, `fastlane`, `build`). The session develops and tests alone; before the commit, the person reads the code file by file in Selo Ops: validates, edits, comments. Nothing is committed before their word.

## The mode

- **Where it sits:** last before the commit, after selo's reviewer, the full suites, the browser test and their fixes, so that the person reads the final code once: before the delta's merge, the commit, and in a worktree the squash and the landing's registration. One guided review for the whole work, all its stages and components together.
- **It implies ` --single-commit`** (`rules-single-commit.md`, read with this file), on `baseBranch` and in a worktree, whatever the person's setting: nothing is committed nor staged before the review ends.
- **Its lanes:** `fastlane` (` --iterate` included: the loop, its validation, then the review) and `build`; `pilot` passes it to them. `blueprint`, `mockup`, `review`, `grill`, `try` and `pilot land` never take it: they write no code to commit. Chosen for one work, never remembered; a prompt that resumes a work may carry it, the stages already committed then being read too (`base`, below).
- **The approvals do not change:** once the review ends, a build commits, a fastlane on `baseBranch` still asks its commit yes as the person's `SELO_MODE` says. It waits on the person whatever ` --questions` says; the other questions keep their value.
- **What it covers:** the application code and its tests that the work created, changed or deleted. The specs, the blueprint, a mockup, the changelog, a handoff file, a regenerated client, a lock file are not listed. A work with no file to list has no guided review: say so in one line and go on to the commit.

## The list

Written as JSON in **the list file**, `{git-common-dir}/selo/guided-reviews/{name}.json` (`git rev-parse --git-common-dir`, made absolute, forward slashes; `{name}`: the blueprint's name, a fastlane's work named like a blueprint), outside the repository, 256 KB at most:

```json
{
  "lane": "fastlane | build",
  "base": "full hash of the commit the work is compared with",
  "checks": {
    "tests": { "ok": true, "line": "api 412 tests, web 388 tests" },
    "browser": { "ok": true, "line": "3 scenarios, no gap" }
  },
  "files": [
    { "path": "api/src/todo.service.ts", "from": null, "component": "api", "test": false,
      "kind": "new | changed | deleted", "line": "what changed in it, one sentence", "answer": null }
  ]
}
```

- **`base`:** the commit before the work's first code commit (`git rev-parse {first}^`), else `HEAD`; always a full commit hash, never a branch name; kept as first written on the later rounds.
- **`checks`:** what the session tested, each with its result (`ok: false`: what still fails, said in `line`); `browser` is `null` when not run (no front change, ` --no-browser`).
- **`files`:** the work's own files only, never another session's nor what a sync brought, in the order of the components' `stages`, within a component of its `layers`, its tests after its code; a file outside every component last (`component: null`). Paths from the root, forward slashes. `from`: the former path of a renamed file (`kind: changed`), else `null`.
- **`line` and `answer`** in `language.chat`. `answer`: what the session did, or replies, to the person's last comment on the file; `null` when there is none.
- Rewritten whole each time, before its mark.

## A review turn

The turn ends on its mark, then its `Status:` line (`rules-ops.md`, **End of turn**), never a question nor the done footer: Selo Ops reads the list from the export and asks the person itself.

- **The mark**, one Bash call: `node ${CLAUDE_PLUGIN_ROOT}/scripts/ops.mjs guided-review {open|done} "{list file}"`, the path always quoted (unquoted, a folder with a space drops the mark).
- **`open`:** the list is written and waits to be read; made again by every turn that ends with the review still open, one answering a side question included.
- **`done`:** the review is over, its last checks passed: made before the commit, or before the commit's question.

## The replies

The person's word comes as a message from Selo Ops opening with `Guided review:`, in English, their text quoted; it is never a new request. Their own words typed in the thread (a comment, « c'est bon ») count the same. Any other message is answered aside (`rules-ops.md`, **A paused work**), the turn ending as a review turn.

- **Comments**, all at once, each with its file:
  1. Pending edits come with a comment as a diff: apply them to the file as they are first, then the comment.
  2. Change the code as the comments ask, tests first, the spec delta following a behaviour that changes (`rules.md`, **The spec follows the code**; a build: its `~` line and **Decided during build**). A comment may rename, add or remove files, or touch one it does not name. A comment that asks a question, or that you cannot follow, gets its `answer` and no change.
  3. Run the build, the lint and the targeted tests of what changed; fix until green.
  4. Write the list again: every file of the work, the ones changed since included, `answer` on each file commented, `checks` updated. Mark `open`, end the turn. Selo Ops tells which files are to read again.
- **Finished:** every file is validated. The message names the files the person edited, already on disk: keep their edits as they are, never rewritten. Asked to format, run the project's own formatter on those files alone (a component's `CLAUDE.md` names it), none when the project has none. Then, when the person edited or commented anything during the review, the full suites of the components changed since the last full run, and the browser scenarios touched when a front changed (none under ` --no-browser`). All green: mark `done`, then the commit as the lane does. **A failure is never fixed alone:** write the fix in the code, say it in the `answer` of each file it changes, write the list again, mark `open`, end the turn: the person reads those files again.
- **Finish without me:** the files left are not read, the comments not sent are dropped. Mark `done`, run the checks of **Finished**, fixing a failure as the lane does without the mode, then commit.

Selo's `reviewer` never runs again after the review opened. A worktree's sync at its landing goes as the lane does, not reviewed again.
