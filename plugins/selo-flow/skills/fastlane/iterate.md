# Fastlane: iterate mode

The prompt ends with ` --iterate`: the person tries changes on the running app, one per turn, and validates the whole once. Nothing is tested, reviewed or committed before that validation. Never in autonomous mode: ` --iterate` with ` --questions none`, `unforeseen` or `business` is refused.

1. **Where.** On `baseBranch`, with no ` --worktree` on the prompt, ask once, before any change: move to a worktree (as ` --worktree` alone would), or stay on the shared checkout, saying the risk: other sessions that touch these files wait for this work's commit. Moving copies this work's uncommitted files there. In a worktree, or with ` --worktree` given, no question.
2. **Steps 1, 2 and 4** of `SKILL.md`'s **Workflow**, without stating the commit subjects yet; of Workflow step 3, only a page stub's bootstrap, written now, uncommitted (the delta's "before" texts come from it), and committed first at the validation, alone. The spec delta waits for the validation.
3. **Start the app** the change touches: `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs {component}` as a background command, its dev servers (they reload on save; a demo holds the slot), as `try` step 2 says. Give the person its url from the `SELO_RUN` line.
4. **Each turn:** the change asked, layer by layer, building after each layer, no test written or run, no lint, no review; mark `code` once, at the first change. Say in a few lines what changed and where to look; the turn's last line is the question `Autre chose, ou on valide ?` (in `language.chat`, bare, ending with `?`), its `Status:` line right above it, never a footer, a turn answering a side question included (`rules-ops.md`, **A paused work**, which holds for Workflow step 11's commit yes too). A change that needs a new page or entity, or a second page: say so at once and stop the loop, the code left uncommitted, with `/selo-flow:blueprint {request}`. A change the person drops is reverted at once, so only the kept state reaches the validation.
5. **Validation** (the person says so): stop what step 3 above started (`try` step 5), then:
   - state the commit subject of each component touched;
   - Workflow step 3's spec delta, written from the final state against the spec as it was at the start, never from the turns' history;
   - Workflow step 5's tests for the final behaviour, the tests the loop broke fixed (mark `tests`);
   - steps 6 to 10 of **Workflow**, then, with ` --guided-review`, the guided review (`SKILL.md`, **Guided review**);
   - Workflow step 11: the bootstrap first, then the components' commits, their messages shown in code blocks, all made on the person's one yes, whatever `SELO_MODE` says (this yes is the validation); in a worktree, committed on its branch without a question, then Workflow step 12.
