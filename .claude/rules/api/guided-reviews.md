---
description: "api — the guided reviews of a session's code. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.{corrections,guided,launched,reviewfiles}.ts"
  - "api/src/seed/demo.guided.ts"
  - "api/test/sessions/sessions.{guided*,reviewfiles}.test.ts"
  - "api/test/sessions/sessions.launched*.ts"
---

# api — the guided reviews

- **Marked by the session** (`session` BR-96 to BR-100, `sessions.guided.ts`): the newest main run whose `guidedReview` (`{step, file, list, at}`) comes in the export; `isWaiting` only in state `turn-ended`. An old export's `stepByStep` is ignored; its `Step-by-step:` replies still are never the request.
  - What the person read is in `session_file_readings`, one row per session and file, deleted once the review is done or archived. The list compares hashes with the disk (cached by mtime, size, inode).
  - A file is one of the list, in the session's folder: refused out of it or through a link out; deleted, binary or over 512 KB, without its content. `base` takes a full commit hash only.
  - `validate` writes edits only when they differ from the disk, the hash shown checked first. Comments and validations send nothing.
  - What is sent is fixed English opening with `Guided review:` (`isGuidedPrompt`, never the session's request), through `replyQueue.reply`; every write is refused while one is being sent. « Formater à la validation » (`settings` BR-36) adds its line to `finish` when files were edited.
- **Launched by the person** (`session` BR-109, BR-110, `sessions.launched.ts`, `session_launched_reviews`): prepared in the background, its list from git (merged: the base branch's commits; else the worktree against the merge base) and one Sonnet run of the to-do estimator's runner (no tool, OS temp folder, 3 minutes). `guidedLaunch`, on the poll, reads paths and the kept log alone. `GUIDED_PLUGIN_MIN`: the selo-flow that has `fastlane guided`.
  - Its files are read from the row's `root`: on disk, or once merged at `commitRead` by `git show`, the edits then kept in the readings alone.
  - The watch's tick starts again a `preparing` row no process holds, and fails a ready one whose worktree is gone.
  - `finish` with no edit that really changes a file (`changedEdits`) ends it, nothing sent. `409 guided_edited` refuses `DELETE` and the archive (`assertArchivable`) over edits on disk not sent.
- **Its worktree is held while the row exists** (`project` BR-55, `guidedHoldsOf`): no landing, whoever asks (`409 landing_guided_review`), skipped by Selo Ops' own, by « Nettoyer ». The order closes the race: the review writes its row before reading `isLandingWorktree`; a landing marks itself starting before reading the holds.
- **Its corrections** (`session` BR-111, `sessions.corrections.ts`): the list in `{git common dir}/selo/guided-reviews/`, then `/selo-flow:fastlane guided {file}: …`.
  - Not merged: a reply; the row stays as the hold until the session is « Terminé » on a run started since (`isCorrected`), archived, or its checkout gone.
  - Merged: a new session, not held by the quota, in a worktree made at `commitRead` and kept through a failed launch; taken again or cleaned only while `isOurs` (HEAD, files and hashes as left, no session in it). That worktree is held against « Nettoyer » until the session is in it.
  - Each send is recorded first in `attempt`. After a timeout or a restart it stays `isPending`, `cancel` and the archive refused `409 guided_sending`, until the tick finds the session that took it (`correctingSession`) or 3 minutes pass, so that it is never sent twice.
  - The export keeps that prompt without its command, cut at 200 characters: `guided {file}: …`.
- Tests: the fake `todoRuns`, `createTestContext({ guidedListTimeoutMs })`.
