# Roadmap: Selo Ops as the remote of Claude Code

Checkpoint of the analysis session of 2026-11-16. It holds everything decided and everything still unknown, so that another session can write the blueprints from this file alone. It is not a spec and not a blueprint: nothing here is built yet. Once a work has its blueprint, the blueprint wins over this file.

## Goal

The person works almost only from Selo Ops, on the phone first, on the PC too: start a session, follow it, answer it, start its next step, without opening the Claude app or a terminal. Claude Code stays the engine on the home PC; Selo Ops is where the person reacts.

- Most sessions are started from Selo Ops (background CLI sessions, `session` BR-24).
- A session started elsewhere (desktop app, terminal) in a project with the selo plugin must still be answerable from Selo Ops when that costs nothing more (the hooks, work 3).
- Remote Control stays on for every launched session: the free fallback for whatever Selo Ops does not cover.

## Source

The analysis started from the architecture notes of "Claude Fleet", a personal tool that drives every Claude Code session of one PC from a phone (copied as is in [reference/fleet-architecture.md](reference/fleet-architecture.md); its section 9, "Lessons learned and pitfalls", is the part to reread before works 3, 4 and 7). What it does: needs-input inbox, Web Push, answers in place, sessions hosted in its own pty, an orchestrator through an MCP server, a tray app. Its facts about Claude Code were observed on 2.1.x and are **not verified here**.

## Decisions

- **Keep selo and Selo Ops.** Fleet has no equivalent of selo (lanes, specs, blueprints), and Selo Ops knows states only the plugin gives (« Commit à valider », « Job done », lane, step). Selo Ops' centre moves from a desktop dashboard to: what waits on me, answer it, start the next thing, be notified.
- **No screen parsing.** Selo Ops never reads a terminal screen to guess a menu, and never types keys into a session's terminal on its own. This is the fragile part of Fleet (its menu parser, stamps and guards).
- **Buttons, not a terminal.** The person answers with buttons. The structured data comes from files and hooks, never from the screen.
- **Hooks are the channel for questions and permissions**, in both directions (work 3), if step 0 confirms it.
- **A live terminal (`claude attach` in node-pty, piped to xterm.js) is out of the plan.** It comes back only if step 0 says a hook cannot carry an answer.
- **Access through a VPN with HTTPS (Tailscale assumed), never a public exposure.** Once Selo Ops answers sessions and starts them (auto mode included), it is a remote shell. The API keeps listening on `127.0.0.1`.
- **The desktop-only zones are frozen, not removed**: diff explorer, zen mode, usage detail. No new work on them for this goal.
- **Not taken from Fleet:** hosted pty sessions, the menu parser and digit typing, the orchestrator MCP and skills (pilot autonomous covers the need), the tray app, context recycling, usage-limit meters.

## Where Selo Ops stands today

| Need | Today | Gap |
|---|---|---|
| Start a session without the Claude app | Done: `claude --bg --remote-control` (`session` BR-24) | The « Nouvelle session » window is marked WIP and built for a desktop |
| See who waits | Done (`session` BR-02, BR-04) | The text of a question asked through Claude Code's dialog is unknown (`session` BR-17, `sessions-live` FR-15) |
| Reach the app away from the PC | API on `127.0.0.1`, no sign-in | Blocking |
| Be notified | Browser notification while the app is open only (`app` FR-05, FR-07) | No push when the app is closed |
| Answer | Never: `sessions-live` non-goal, the page sends to Remote Control | Everything |
| Start the next step | « Action suivante » copies the command (`sessions-live` FR-21, FR-48) | It does not start it |

## Step 0: verify before any blueprint

No code. Read Claude Code's hooks documentation and the selo plugin, and try on a throwaway session. The answers decide the design of works 3 and 6.

Answers of 2026-11-16, from the hooks reference (https://code.claude.com/docs/en/hooks), `claude --help` (CLI 2.1.303) and selo-flow 3.1.0, then checked live the same day: throwaway `claude --bg` sessions in this repository (a trusted folder: `claude --bg` refuses one whose trust prompt was never accepted, "Workspace not trusted"), the test hooks passed through `--settings`, background runtime 2.1.325. Each "Live" line below is that check's result.

- **Q1** — Can a `PreToolUse` hook on `AskUserQuestion` give the answer back to Claude Code (believed: through `updatedInput`), so that the dialog never needs a key typed? If not, what does the model receive when the hook denies the tool with the answer as its reason?
  - **Yes, documented** (section "Tools that require user interaction"). The hook returns `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "allow", "updatedInput": {"questions": [...], "answers": {"{question text}": "{label}"}}}}`. `updatedInput` replaces the whole input, so it repeats `questions`; a multi-select answer joins its labels with commas; `"allow"` alone is not enough for this tool. The input the hook receives: `questions` (1 to 4), each with `question`, `header`, `options[{label, description}]`, optional `multiSelect`. A deny with the answer as its reason is not a documented route: not needed. Live: confirmed in a background session; no dialog, the model received `"Which colour do you prefer?"="Blue"` from the hook and the turn ended 13 s after it started.
- **Q2** — What is the longest a hook may wait (default and configurable timeout)? What does Claude Code show while a hook waits, and what happens at the timeout (expected: the normal dialog shows, a clean fallback)?
  - `timeout` per hook, in seconds; default 600 for a command hook (shorter only on `UserPromptSubmit` and a few model-switch events); no maximum documented. `statusMessage` sets the spinner text while it runs. At the timeout the hook is cancelled and its output dropped; on `PreToolUse` the tool call is not blocked (unless `onFailure` says so), so the flow goes on. Live: a hook sleeping past a 5 s `timeout` was cut at 5 s, then the session waited on the normal dialog (job `tempo: "blocked"`, `needs: "answer: …"`): the clean fallback holds.
- **Q3** — Does a `PermissionRequest` hook allow or deny a permission prompt the same way, and does it receive the tool and its input?
  - **Yes, documented.** Input: `tool_name`, `tool_input`, `permission_suggestions` (`mcp_server` for an MCP tool). Output: `{"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": {"behavior": "allow" | "deny", "updatedInput": {...}, "message": "...", "interrupt": false}}}`; `updatedInput` on allow only, `message` and `interrupt` on deny only; an allow never overrides a matching deny rule; exit code 2 is ignored for this event. Where no prompt can be shown, the hooks still run and the call is denied when none decides. Live: it fires in a `claude --bg` session in `default` mode (input `tool_name`, `tool_input`, `permission_suggestions`), and a deny's `message` reaches the model as the tool's result. In `auto` mode (the person's default) the same command was allowed without any prompt, so no hook fired: the hook only sees what would have prompted.
- **Q4** — Does `claude --bg --resume {sessionId} "{prompt}"` take a prompt? Fleet reports that it starts the resumed conversation under a new session id: what does that do to the export, to `session_links` and to the session's identity in Selo Ops?
  - **Yes, under the same id, on two conditions (live).** `claude --bg --resume {id} "{prompt}"` on a stopped session, with no other flag, "woke session {id} with its saved options": same session id, same Remote Control session, the history kept, the prompt run as the next turn. A copy under a new id (with the history, a new Remote Control session) comes when either condition fails:
    - the session is still running, and a background session whose turn ended is still running (idle): stop it first (`claude stop {job}`, then wait for the stop to land; a resume right after the stop still made a copy);
    - any flag is passed (`--remote-control` included): "keeps its own saved options, so the flags you passed started a copy".
  - So work 6 is: stop the idle session, then resume it with the prompt alone. Its export file, `session_links` and identity in Selo Ops hold.
  - Found on the way: `claude --bg` ignores `--session-id` ("--bg manages the session id; ignoring --session-id") and prints its hints after the `backgrounded · {id}` line. Selo Ops' launcher (`session` BR-24) passes `--session-id` and takes the last stdout line as the id: to check before work 2.
- **Q5** — How does selo ask the commit's yes: plain text at the end of a turn (then it is work 6) or an `AskUserQuestion` dialog (then it is work 3)?
  - **Plain text: work 6.** selo's rules ("Commit messages are proposed before the commit"): the exact message in a code block as the turn's last text, with the question in the same message or in the app's next-step box; Selo Ops already reads it as « Commit à valider ». In selo-flow, only `grill` and `setup` use the question tool; their questions go through work 3.
- **Q6** — Can a `Stop` hook hold the end of a turn, wait for a text from Selo Ops and hand it to Claude as an instruction? Only needed for sessions open elsewhere (see work 6).
  - **Yes, documented.** It returns `{"decision": "block", "reason": "{text}"}` (or exit code 2 with the text on stderr): Claude continues the turn with the reason. Guard: `stop_hook_active` is true while a stop hook already continues the turn, and Claude Code caps consecutive continuations at 8, reset by any tool call (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`). Same 600 s default as Q2: the person must answer within the hook's wait, or the turn ends as usual.
- **Q7** — Does `~/.claude/jobs/{id}/state.json` hold `block.questions` for a pending question of a background session (Fleet says so, without `multiSelect`)? Only a fallback source if the hook cannot write the question.
  - **Yes (live), and no longer needed:** Q1 makes the hook the source. While a background session waited on a question, its `state.json` held `tempo: "blocked"`, `needs: "answer: {question} ({label} · {label})"` and `block.questions[{question, options[{label, description}]}]`: no `header`, no `multiSelect`, as Fleet says. A fallback for a question the hook missed (a timeout). The file also holds the session's environment (`providerEnv`): never served whole.

**Consequence for the works.** Step 0 is done. Work 3 goes ahead on hooks (Q1, Q2, Q3), no live terminal; its open choice stays the wait (600 s default, configurable), and a permission reaches it only when the session's mode would prompt. Work 6 stops the idle CLI session, then resumes it by id with the prompt alone (Q4), and carries the commit's yes (Q5); the `Stop` hook stays the option for sessions open elsewhere (Q6). Before work 2: check the launcher's `--session-id` and id parsing (Q4).

## Works

One blueprint each (work 1 may be a fastlane), in this order. Each one delivers something usable alone. Every work that makes Selo Ops act on a session changes the non-goal « Acting on a session » of `sessions-live` and `session` BR-01 (« it never writes to any of them »): its spec delta says so.

### 1. Phone access

- The VPN with HTTPS in front of the web and the API: a setup on the PC, documented, no application code.
- In the API: a Host allowlist (loopback, the machine's names, the VPN name) and an `Origin` check on every non-GET request, against DNS rebinding and cross-site requests.
- Depends on: nothing. Needed by work 4 (Web Push requires HTTPS).
- Not decided: which VPN (Tailscale assumed, not installed nor tried), and whether a sign-in is wanted on top of it.

### 2. « Action suivante » starts the command

- The button starts the command in a new CLI session in the session's folder, through the existing launcher (`session` BR-24), behind the launch recap or a lighter confirmation; copying stays available.
- It works because selo resumes from files (a committed blueprint), not from the session's memory.
- Only while « Lancer les sessions en CLI » is on (`settings` BR-05).
- Depends on: nothing. Touches `sessions-live` FR-21, FR-48, FR-26.

### 3. Questions and permissions through hooks

- **Plugin side (the selo repository, selo-feed), first:** a hook writes the pending question into the export (text, header, options with descriptions, multi-select) and the pending permission (tool, command), then waits for an answer file Selo Ops writes, and hands the answer back to Claude Code. At its timeout it gives up and the normal dialog shows.
- **Selo Ops side:** the question's text and options show wherever « ce qui est attendu » shows; one button per option, a free-text field, « Autoriser » / « Refuser » for a permission; the answer is tied to the question it was shown for (a question already answered or replaced refuses the answer, as Fleet's stamps do).
- Holds for any session of a project with the plugin, whatever started it.
- While the hook waits, the dialog does not show in Claude Code: decide between a short wait and an explicit « je suis au téléphone » mode in Selo Ops.
- Closes the gap of `session` BR-17 and `sessions-live` FR-15.
- Depends on: step 0 (Q1, Q2, Q3, Q5). If Q1 says no: fall back to showing the question read-only (Q7) and reconsider the live terminal.

### 4. Web Push

- A service worker, VAPID keys, the push subscriptions kept by the API; the installed app (`app` FR-06) receives pushes when closed.
- The detection of a state change moves from the browser's 5 s poll to the server, which must then watch the export on its own.
- The states that notify stay the person's choice (`app` FR-05, FR-07), now kept on the server; no push for a session open on a device.
- From Fleet, to check: on Android the subscription exists only after a tap in the app; the notification icon must be a PNG and the badge monochrome; a push per change, never per poll.
- Later, not in the first blueprint: answer buttons in the notification itself.
- Depends on: work 1.

### 5. « Nouvelle session » for the phone

- Redo the window marked WIP (`sessions-live` FR-44 to FR-47), phone first, « Simple » mode first.
- A mockup first (`/selo-flow:mockup`), then the lane that builds it.
- Depends on: nothing.

### 6. Reply to an idle session

- For a CLI session whose turn ended (a commit proposed as text, « continue », a free follow-up): buttons for the usual replies and a free-text field.
- Sent by resuming the session with a prompt (Q4), no terminal.
- A session open elsewhere (desktop app, terminal) is not resumed this way, since that would run a second copy beside the open one; the `Stop` hook (Q6) is the candidate for those, built only if the need shows.
- Depends on: step 0 (Q4, Q5).

### 7. Conversation in the detail

- The session's transcript rendered as a thread of messages in the detail, read-only, refreshed with the page.
- From Fleet, to check: a pending question is not in the transcript until it is answered (it comes from work 3); some models write the visible message as a plaintext `thinking` block; a long paste is stored inside `<pasted_content>` tags.
- Depends on: nothing.

## Not covered, known

- Writing to a session while it works (correcting it, interrupting it): only « Arrêter », then a new session.
- Dialogs no hook covers: the trust prompt of a folder never opened, a plan's approval.
- Attachments and images in a prompt, dictation.
- A session of a project without the selo plugin: read-only, as today (`session` BR-12).

Remote Control covers these four in the meantime.

## Risks

- Everything in work 3 rests on hooks that wait. A short maximum wait means answering from the phone only works inside that window.
- Work 3 changes the selo plugin, which every selo project runs: a hook that hangs or fails must never block a session (`session` BR-23 exists because a stop hook once timed out).
- An answer written by Selo Ops is an action on the person's machine: the VPN is the boundary, the Host and `Origin` checks the second line.

## How to use this file

In a new session: run step 0 first and write its answers under each `Q`, then write the blueprints one at a time with `/selo-flow:blueprint`, in the order above. Works 2, 5 and 7 depend on nothing and can run in worktrees in parallel. Remove a work from this file once its blueprint is committed.
