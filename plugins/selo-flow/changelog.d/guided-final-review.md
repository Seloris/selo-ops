minor: the guided review replaces step-by-step development (Selo Ops #298)

Step-by-step development (#273) had the person validate a plan, then wait on the session at each file, tests red first: one wait per file, on code that the review and the suites would still change. What the person wants is to read the final code before it is committed. ` --guided-review` on `pilot`, `fastlane` and `build` (`reference/rules-guided-review.md`): the session develops, tests and is reviewed alone, with no plan to validate and nothing committed (it implies ` --single-commit`), then ends its turn on the work's files, in the order of the components and their layers, tests after code, for the person to validate, edit or comment in Selo Ops. Comments come all at once and bring the review back; « finished » tests again what the person edited, then commits; a test that then fails is never fixed alone.

- **The list** is JSON in `{git-common-dir}/selo/guided-reviews/{name}.json`, outside the repository; the mark is `ops.mjs guided-review {open|done} "{list file}"` (`rules-ops.md`), which replaces `ops.mjs step`.
- **Autonomous `pilot`**: the subagents run as without the option; the last one stops before the merge and the commit, the orchestrator marks, ends its turn, and passes each reply word for word (`rules-orchestrator.md`, **Guided review**). An interactive `pilot` stops at the blueprint's commit as usual, its `Next:` prompt carrying the option.
- **` --step-by-step` is gone**, with no alias: a prompt that still carries it stops before any code and gives the same prompt with ` --guided-review`; ignored, it would commit code the person meant to read.

Version {version}.
