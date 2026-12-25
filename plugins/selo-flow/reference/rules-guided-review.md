# Rules: the guided review

Read with `rules.md` when the prompt has ` --guided-review` (`pilot`, `fastlane`, `build`), or for `/selo-flow:fastlane guided …` (**After the work**, last). The session develops and tests alone; before the commit, the person reads the code file by file in Selo Ops: validates, edits, comments. Nothing is committed before their word.

## The mode

- **Where it sits:** last before the commit, after selo's reviewer, the full suites, the browser test and their fixes, so that the person reads the final code once: before the delta's merge, the commit, and in a worktree the squash and the landing's registration. One guided review for the whole work, all its stages and components together.
- **It implies ` --single-commit`** (`rules-single-commit.md`, read with this file), on `baseBranch` and in a worktree, whatever the person's setting: nothing is committed nor staged before the review ends.
- **Its lanes:** `fastlane` (` --iterate` included: the loop, its validation, then the review) and `build`; `pilot` passes it to them. `blueprint`, `mockup`, `review`, `grill`, `try` and `pilot land` never take it: they write no code to commit. Chosen for one work, never remembered; a prompt that resumes a work may carry it, the stages already committed then being read too (`base`, below).
- **The approvals do not change:** once the review ends, a build commits, a fastlane on `baseBranch` still asks its commit yes as the person's `commit` says (`rules.md`, **Settings**). It waits on the person whatever ` --questions` says; the other questions keep their value.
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
  2. Change the code as the comments ask, tests first, the spec delta following a behaviour that changes (`rules-specs.md`, **The spec follows the code**; a build: its `~` line and **Decided during build**). A comment may rename, add or remove files, or touch one it does not name. A comment that asks a question, or that you cannot follow, gets its `answer` and no change.
  3. Run the build, the lint and the targeted tests of what changed; fix until green.
  4. Write the list again: every file of the work, the ones changed since included, `answer` on each file commented, `checks` updated. Mark `open`, end the turn. Selo Ops tells which files are to read again.
- **Finished:** every file is validated. The message names the files the person edited, already on disk: keep their edits as they are, never rewritten. Asked to format, run the project's own formatter on those files alone (a component's `CLAUDE.md` names it), none when the project has none. Then, when the person edited or commented anything during the review, the full suites of the components changed since the last full run, and the browser scenarios touched when a front changed (none under ` --no-browser`). A wait for the app's one instance (`rules-run.md`, **The one instance**) ends the turn on its `Status:` line, without a mark: nothing is to read; resumed, the review goes on from there. All green: mark `done`, then the commit as the lane does. **A failure is never fixed alone:** write the fix in the code, say it in the `answer` of each file it changes, write the list again, mark `open`, end the turn: the person reads those files again.
- **Finish without me:** the files left are not read, the comments not sent are dropped. Mark `done`, run the checks of **Finished**, fixing a failure as the lane does without the mode, then commit.

Selo's `reviewer` never runs again after the review opened. A worktree's sync at its landing goes as the lane does, not reviewed again.

## After the work

`/selo-flow:fastlane guided {list file}: {message} [--worktree {name}] --questions none`: Selo Ops launched the review itself on a work already finished and committed, wrote its list file, and the person read the files there. It sends this prompt with their first word, only when they commented or edited something. The path ends at `.json`, before the colon; it may hold spaces and a drive's colon.

- **The start.** The worktree first (`rules-worktree.md`, **Choosing the checkout**), never on `baseBranch`: with no worktree nor branch of its own, stop and say so. Then the list file: missing or unreadable, stop before any code and say so. The message is the person's word, not a request: no approach, no size stop, no `reviewer`, no lane switch. A comment that asks for more than a correction (a new page, an entity) gets its `answer`, saying the lane to use, and no change.
- **What is on disk is theirs.** The uncommitted changes found at the start in the listed files are the person's edits: kept, and part of the work. In a session that did not do the work, read what it was first: `git log {base}..HEAD -- {paths}`, the specs its `Spec:` lines name, its blueprint.
- **The message** is one of **The replies**, done as it says there (comments: the list written again in the same file, `base` and `lane` kept, `checks` filled, `open`, the turn ended; finished; finish without me). Later rounds come as `Guided review:` messages. Nothing is committed before the review ends; a question in a comment with no defensible reading gets its `answer`, never a question.
- **The spec** follows a behaviour that changes, straight in its page or domain sheet, as a fastlane's (`rules-specs.md`, **The spec follows the code**); a blueprint with `Spec merged` ticked is never edited, one still open takes the `~` line in its delta.

Once the review is over, its checks green and `done` marked, one of three ends, without a question:

- **Not merged** (the session's own branch): `landing.mjs show {worktree}` first; an entry `landing`: stop before any commit and say so. Then the corrections committed on the branch, `fix({name}): guided review — {summary}`, with their `Spec:` line. An entry: `rules-landing.md`, **The landing**, step 1, the suites of its step 2 when the sync changed a component, then step 3: the corrections squashed into the work's commit, which keeps the entry's subject and body (the corrections added as the message style allows, their ids joining its `Spec:` line), and `landing.mjs add` with `--base` alone, which keeps its blueprint and changelog. The work's changelog fragment is reworded only when the corrections made it wrong. No entry (exit 6): a work never registered stays not registered, the corrections' commit its last.
- **Merged** (a new worktree made from `baseBranch`, the prompt's `--worktree`): a work of its own, committed as fastlane's step 11 says, with its own changelog entry when it is a change the user sees, then `rules-landing.md`, **The landing**, steps 1 and 3. The work's former commits are never touched.
- **Nothing changed** (every comment only answered, or the changes undone): no commit, no squash, no `add`: an entry already registered stays as it is, a new worktree is left clean for « Nettoyer ». The turn ends with the done footer, its recap line alone.
