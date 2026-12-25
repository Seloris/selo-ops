---
description: "api — « File de test ». Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.{landed,landingtool,migrations,testqueue,testruns}.ts"
  - "api/test/projects/projects.testqueue*.ts"
  - "api/src/seed/demo.testqueue.ts"
  - "api/test/seed/demo.testqueue*.ts"
---

# api — « File de test »

`project` BR-56 to BR-64, `ticket` BR-31, BR-32, `session` BR-113, `settings` BR-41.

- **The setting:** `SELO_TEST_QUEUE` in the project's `.claude/settings.local.json` alone (`settings.isTestQueueOn`); `422 plugin_too_old` under `MIN_TEST_QUEUE_PLUGIN`, turning it off `409 branch_under_test`. A settings file that cannot be read lands nothing on a project whose queue was last read on (`stateNow`, `409 test_queue_unreadable`).
- **One rule, `heldBack`,** says which entries wait for their test, for the landings, the sessions list, the dev agent's event and `assertLandable`, which every landing calls (`409 landing_awaiting_test`, `branch_under_test`).
- **A work's choice:** `isTested` on its ticket, else `session_test_choices` (a session with no ticket; an orchestrator's child starts with its ticket's), unset following the project's; read as `testChoice(s)` with its `lock`. No agent tool takes it: it is the person's.
- **What is under test** (`createUnderTest`, `project_test_branches`): the checkout's HEAD decides, but `updating`, `merging` and `merge-failed` hold without the HEAD.
- **Freed worktrees** (`freeTick`, only in Selo Ops' base checkout: `push.md`): through the installed plugin's `landing.mjs free`, one write at a time per project (`oneAtATime`), a refusal kept as `freeBlock` and tried again after 30 s. An entry's `freedAt` alone says it was, never « Orphelin ». A reply (`restoreFor`), a launch (`restoreForLaunch`) and the entry's removal (`removeEntry`) make the worktree again first.
- **The test** (`projects.testruns.ts`): one action per project at a time (`act`), answering once `landing.mjs` is done. Its `tick`, before `freeTick`, settles each row on what the HEAD, the entries and the sessions say (`settleRow`: an update ended, a merge landed or failed, a restart), then launches the oldest merge asked (`isMergeAsked`).
- `/problem` starts the fix in the checkout, its files' references (`session` BR-55) in the command, their ids and names kept in `problem_files`; `/abandon` undoes the test (`landing.mjs untest --abort`), removes the entry and marks the ticket (`abandonedMark`); `project_abandoned_migrations` keeps the tested one's migrations until `…/migrations-done`.
- **The main checkout under test** takes no launch, recreation, setup, « Sur le checkout » nor reply (`assertCheckoutFree`, `409 checkout_under_test`), but for the agents that edit no code (`editsNoCode`), a command with `--worktree` and the test's own session.
- **Its folder is then on an entry's branch:** read a changelog or a version through `createLandedReader` (`projects.landed.ts`), never from the folder. `projects.migrations.ts` asks git once per commit.
- **A branch that waits for the instance, or whose instance is lent** (`isPassDue`, `testQueue.waiting`, `restartFailure`): `.claude/rules/api/instance-queue.md`.
- Tests: the plugin's own script on real temporary repositories, `SELO_CLAUDE_HOME` a temporary folder; the demo's `queue-*` projects run it too.
