---
name: mockup
description: "Mock up a change of a front before any code: one static HTML file on the front's skin under .planning/mockups/, iterated with the person until they validate it. Use when the person wants to see a change before it is coded, asks for a mockup, a maquette, a sketch of a screen, or to compare layouts."
argument-hint: "{request} [--worktree [{name}]] [--relay] | revise {file}: {changes}"
---

# Mockup first

A change of a front, seen and approved before any code. Writes one file, `.planning/mockups/{YYYY}-{MM}-{DD}-{name}.html`; never code, never a spec; on `baseBranch` never a commit, in a worktree one commit of the validated file on its branch (step 6). The lane that builds the change (`/selo-flow:fastlane {request} --mockup {file}`, `/selo-flow:blueprint {request} --mockup {file}`, or `/selo-flow:pilot {request} --mockup {file}`, which picks one) commits the file with its work when it is not yet, and compares the result with it in its browser test.

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` and `rules-ops.md` (end of turn, the validated mark) first, plus `rules-worktree.md` on a branch other than `baseBranch` or with ` --worktree`, `rules-run.md` to screenshot a page that exists; then the manifest, then the front's design: `reference/ui-design.md`, `skins/README.md`, `skins/recipes.css`, `skins/{skin}/SKIN.md`, `skins/{skin}/tokens.css`, and the `## Design` section of the component's `CLAUDE.md` (it wins).

## Input

`/selo-flow:mockup {request}`, optionally ending with ` --worktree [{name}]` (`rules-worktree.md`, **Choosing the checkout**; the mockup is then drawn, and committed, there), or `/selo-flow:mockup revise {file}: {changes}` to resume one (go to step 5; a file missing from this checkout: stop, naming the worktrees that hold it, `rules-worktree.md`). It needs the person's eye: never ` --questions none`. Under `pilot`'s autonomous mode it runs as a subagent with ` --relay` (**Relayed** below): the orchestrator shows the file and carries the person's words.

## Procedure

1. **Context.** The front: the component the request names, else the only one with a `url`; ask when several have one. With no `skin`: draw with `modern`'s tokens and say so. Read the specs of the pages touched (`.planning/pages/`, `.planning/domain/` for the glossary) and their code; a broad sweep goes to an `Explore` subagent. A page that exists: start the front as `try` step 2 says, take a screenshot of the page at each width the mockup shows, stop what you started (`try` step 5). Facts are looked up, never asked.
2. **Name it.** Kebab-case, short, about the result (`due-date`); the date from `node ${CLAUDE_PLUGIN_ROOT}/scripts/timestamp.mjs`.
3. **Draw** the file in one pass:
   - **Head:** `<head>` opens with the charset meta, the viewport meta and the `<title>`, before the `<style>`: the validated mark goes right after the `<title>` (step 6) and must sit in the file's first 8 KB.
   - **Self-contained:** the skin's `tokens.css`, then `recipes.css`, then the component's `overrides.css` when it has one, copied into one `<style>`; no link to a local file, no script, no external resource except the skin's fonts from Google Fonts when `SKIN.md` names Google faces. The file renders the same in the browser pane, as an Artifact, or opened alone.
   - **Plates:** one `<section>` per state the change shows (filled, empty, loading, error, a dialog open) and per width (360 px and the desktop width the component's `CLAUDE.md` names, else 1280 px), each titled in `language.chat` with what it shows. Elements from `recipes.css` with its class names, the rules of `ui-design.md`; a look the application adds beyond the recipes (a row's pinned border, a button variant) is copied from the component's own styles, with its token names; a part of the page the change does not touch is copied as the screenshot shows it, so only the change stands out.
   - **Content:** realistic data in the application's language, its terms from the glossary; never lorem ipsum.
4. **Show it.** Publish it as an Artifact when the session has the Artifact tool (private; each iteration republishes the same file, same URL), else open it in the browser pane. The skin is the design: an artifact design guidance never restyles the mockup; it may add what the Artifact needs around it (a `<title>`, the viewport meta, the skin's dark values repeated under the theme selector the Artifact uses). Two layouts in doubt: both as plates of the same file, or side by side in an inline widget, for the person to pick. Say in a few lines what differs from the page today, the states drawn, and the behaviour questions the drawing raised (a rule, a new data): they go to the lane, the spec is not touched here.
5. **Iterate** with targeted `Edit`s, then show it again. A mockup that carries the validated mark (`revise {file}`, or a change asked after step 6) loses it first: remove the `selo:mockup` meta before the first edit. Each turn ends the same way: the turn's last line is the question `Autre chose, ou on valide ?` (in `language.chat`, bare, ending with `?`: Selo Ops reads it as a question), its `Status:` line right above it (`rules-ops.md`, **End of turn**), never a footer, a turn answering a side question included (`rules-ops.md`, **A paused work**); a next-step box may carry the same question, the line stays in the text. A plate that drifts from the skin (a colour, a size outside the tokens) is fixed, never kept.
6. **Validated** (the person says so): write the validated mark (`rules-ops.md`, **The mockup's validated mark**) on the line right after the `<title>`, never earlier in the loop. On `baseBranch` the file stays uncommitted, so the lane runs in this checkout (a lane in another worktree does not find it). In a worktree it is committed on the branch at once, without a question (`rules-worktree.md`): `git add {file}`, then in a second call `git commit --only -m "docs({page}): mockup — {name}" -m "Spec: none (mockup)" -- {file}` (`rules.md`, **Writing code**: one command per call), the page's slug as scope (`app` for the shell), so any session that enters the worktree finds it; a re-validation after `revise` commits again, same subject; the landing's squash carries them. End with the done footer (the commit line in a worktree), its recap line and one `Next:` line: `pilot` picks the lane (`rules-ops.md`, **The next steps**), never ` --questions` since a mockup is drawn with the person: ``Next: {Build it, the browser test compared with the mockup, in language.chat} · `/selo-flow:pilot {request} --mockup .planning/mockups/{file}` ``; in a worktree, ` --worktree {name}` after the mockup and the worktree with its slot in the summary (``Next: {Build it in the worktree due-date (slot 2), in language.chat} · `/selo-flow:pilot {request} --mockup .planning/mockups/{file} --worktree due-date` ``). Dropped: delete the file and say so.

## Relayed

The prompt ends with ` --relay` (sent by `pilot`'s autonomous mode, `rules-orchestrator.md` **Mockup step**): a subagent draws, the orchestrator stands between it and the person. As the procedure above, except:

- No question: the front, a layout in doubt (both as plates), anything else takes its recommended answer, said in the report.
- Step 4 shows nothing: the report gives the file's path, what differs from the page today, the states drawn and the behaviour questions, in the caveman voice. The orchestrator shows the file.
- Step 5: each message received is the person's changes; apply them, report what changed. No `Status:` line, no question.
- Step 6, on the message that says the person validated: the mark, the worktree's commit; the report gives the file and the commit. No footer, no `Next:` line (`pilot` goes on). Dropped: delete the file and report it.

## Rules

- A mockup is a drawing, not a spec: no FR or BR is written from it; the lane writes the spec delta.
- Never edit the application's code or styles to draw the mockup.
