# Claude Fleet: architecture notes

Claude Fleet is a personal tool: one place to see and drive every Claude Code session running on one home PC, from a desktop browser, a phone or a tray app. It was written for personal use over a few days of intensive work with Claude Code. It is not a product, has no installer beyond a few scripts, and assumes one owner, one Windows PC and a reverse proxy at home. This document explains how it works and why it is built that way, so you can reuse the ideas in your own version.

The most valuable part is probably not the code but what it taught about how Claude Code behaves when another program reads and types into it. Those lessons are spread through the sections below and summarised in [Lessons learned](#9-lessons-learned-and-pitfalls).

Versions in use while it was built (not pinned anywhere in the repo): Claude Code 2.1.x (late 2026), a pre-release Node 27, Windows 11. Several behaviours below are undocumented and may change in any Claude Code release.

Placeholders used here: `fleet.example.com` is the public hostname, `~` is the user's home directory, `<repo>` is where Fleet is checked out.

---

## 1. What Fleet is and the problems it solves

Running many Claude Code sessions at once (some in terminals, some in the background, some started from a phone) creates a few problems:

- **Who is waiting on me?** A session blocked on a question or a permission prompt does nothing until someone looks at its terminal. Fleet has a **needs-input inbox**: every session with a pending question, menu, permission prompt, failure or unread final report, in one list.
- **I'm not at the PC.** Fleet sends **Web Push notifications** to the phone and lets you **answer from the phone or the desktop** in place: tap an option, type free text, or open a live terminal.
- **Too many sessions to follow by hand.** Fleet ships an **MCP server and two skills** that turn one Claude Code session into an **orchestrator**: it launches child sessions, follows them, relays all their questions in one combined form, delivers your answers and hands back results.
- Smaller things that came along: start sessions from the phone (folder, model, name, attachments, dictation), archive, resume, pin, usage-limit meters with alerts, context-window gauges and "recycling" of sessions whose context is nearly full, links to the claude.ai artifacts a session published.

What it is not: a replacement for Claude Code's own UI or for claude.ai remote control. It wraps the real CLI; everything a session does still happens in a normal Claude Code process.

---

## 2. High-level architecture

```mermaid
flowchart LR
  subgraph PC["Home PC (Windows)"]
    direction TB
    CC_BG["claude --bg sessions<br/>(owned by Claude Code's daemon)"]
    CC_TERM["terminal sessions<br/>(started by hand)"]
    subgraph Node["Fleet service (Node, one process)"]
      HTTP["HTTP + SSE + WebSocket server<br/>(src/server.js)"]
      FLEET["collector / actuator<br/>(src/fleet.js)"]
      HOSTED["hosted sessions<br/>node-pty + headless xterm mirror<br/>(src/hosted.js)"]
      SCREEN["screen reader<br/>claude attach in a hidden pty<br/>(src/screen.js)"]
    end
    FILES[("~/.claude<br/>jobs/*/state.json, timeline.jsonl<br/>projects/**/*.jsonl transcripts")]
    MCP["Fleet MCP server (stdio)<br/>mcp/fleet-mcp.mjs"]
    ORCH["orchestrator session<br/>(/orchestrate skill)"]
    FLEET -- "claude agents --json --all" --> CC_BG
    FLEET -- reads --> FILES
    SCREEN -- "claude attach &lt;id&gt;" --> CC_BG
    HOSTED -- "spawns claude.exe" --> CC_H["hosted sessions"]
    ORCH -- stdio --> MCP
    MCP -- "HTTP on 127.0.0.1 + key" --> HTTP
  end
  PROXY["Reverse proxy (TLS)<br/>fleet.example.com"] --> HTTP
  PHONE["Phone PWA"] --> PROXY
  DESK["Desktop browser / Tauri tray app"] --> PROXY
  HTTP -. "Web Push" .-> PUSH["Browser push service"] -.-> PHONE
```

### 2.1 The Node service

One Node process (`src/server.js`) on the home PC. No database: state lives in JSON files in a `data/` directory (sign-in credentials, session db with roles/parents/pins, push subscriptions, mute state, handoff notes, logs). It serves:

- the web UI (a single-page app in `public/`, plain JS, no framework build step);
- a JSON API under `/api/*`;
- a Server-Sent Events stream for live session updates;
- a WebSocket (`/ws/term`) for live terminals (xterm.js in the page).

Dependencies are deliberately few: `@lydell/node-pty` (prebuilt node-pty that worked on a pre-release Node), `@xterm/headless` + unicode11 addon, `@simplewebauthn/server` for passkeys, `web-push`, `ws`, `marked` + `dompurify` for rendering transcripts, `qrcode`.

### 2.2 Discovering sessions

Fleet polls `claude agents --json --all` (every 15 s, plus a debounced refresh when `~/.claude/jobs` changes or a hosted pty produces output). That listing gives id, sessionId, name, kind, cwd, pid, status and, for background jobs, a job id. For each entry Fleet then reads:

- **`~/.claude/jobs/<id>/state.json`** for background jobs: state, `detail`, `needs`, and, crucially, `block.questions`: the pending `AskUserQuestion` call with its questions and options, written while the question is pending.
- **`~/.claude/jobs/<id>/timeline.jsonl`** for the last report of a background job.
- **The transcript** (`~/.claude/projects/<project>/<sessionId>.jsonl`), read from the tail (512 KB, larger if needed) and cached by mtime: conversation history, last interaction time, whether the turn ended (`system` entries with subtype `turn_duration`), context usage (token counts in assistant `usage`, `compact_boundary` entries), artifacts published.
- **The screen**, when the files are not enough (see section 3).

### 2.3 Two kinds of sessions Fleet can start

| | Background (`claude --bg`) | Hosted (Fleet's own pty) |
|---|---|---|
| Started with | `claude --bg --remote-control -n <name> <prompt>` | `claude --remote-control -n <name> <prompt>` spawned in node-pty by Fleet |
| Owned by | Claude Code's background daemon | the Fleet process |
| Survives a Fleet restart | yes | **no**: the pty dies with Fleet (resumed on startup, see section 8) |
| Questions read from | `state.json` (`block.questions`) + screen via `claude attach` | the pty's headless xterm mirror |
| Answers typed into | a hidden `claude attach <id>` pty | the pty directly |
| Live terminal ("Join") | `claude attach` in a new pty per viewer | viewers attach to the same pty |
| Why it exists | survives restarts, cheap | some tools only exist in an interactive session (for example the Artifact tool needed a connected client at the time), and the screen is always available |

A hosted session is a `HostedSession` (`src/hosted.js`): a node-pty running `claude.exe` at 120×40, whose output is written both to every attached WebSocket viewer and to an `@xterm/headless` terminal (the "mirror") that Fleet can read at any time, cell by cell, including attributes such as dim. The mirror is what makes screen parsing reliable and cheap for hosted sessions.

For background sessions, Fleet spawns `claude attach <id>` in a hidden pty with its own headless terminal (`ScreenClient` in `src/screen.js`), waits for the output to settle, reads the screen, and closes it. The same mechanism is used to type answers.

Environment hygiene: when Fleet spawns `claude`, it strips `NO_COLOR`, `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID` and `CLAUDE_JOB_DIR` from the environment, so a session started from Fleet (which may itself run under a Claude session during development) is not mistaken for a nested child and renders colours normally.

### 2.4 Web UI / PWA

`public/` is a hand-written SPA: three panes on a wide desktop (session rail, inbox or conversation, details + terminal), a drawer layout on narrower screens, a phone layout. It is an installable PWA (manifest, maskable icons, service worker with an offline page) so the phone gets push notifications and a home-screen icon. The conversation view renders the transcript (markdown, collapsible pasted text, "question → chosen option" cards, attachments), and the question card renders pending questions with their options, descriptions and previews, each answerable in place.

### 2.5 Desktop tray app

`desktop/` is a small Tauri 2 app (a few MB): a tray icon with a badge (inbox count), a pop-up window that loads the real Fleet page from `https://fleet.example.com`, native notifications, start at login, and `fleet://` deep links (single-instance: a second launch forwards the link). The page talks to the shell through `window.__TAURI__`, and the Tauri capability grants the remote page only two commands (`set_badge`, `notify`) and only for the Fleet origin. Since the UI is served by Fleet, most UI changes need no desktop rebuild. GitHub Actions builds Windows and Linux installers (plus an Arch package); Fleet serves them on a signed-in `/downloads` page.

### 2.6 Access from outside

Fleet listens on the LAN; a reverse proxy at home terminates TLS for `fleet.example.com` and forwards to it (the proxy must have WebSocket support on, or the terminal shows "disconnected"). The firewall only needs to admit the proxy. Passkeys are bound to the public hostname, so even the PC itself signs in through the public URL.

---

## 3. Reading state: questions, menus, permission prompts, previews

Fleet has two sources of truth and needs both.

### 3.1 From files

- Background jobs write their pending `AskUserQuestion` into `jobs/<id>/state.json` under `block.questions` (question, header, options with labels and descriptions, sometimes previews). This is the cleanest source: structured, exact labels. It omits `multiSelect` and `header` in some cases, so those come from the screen.
- Transcripts give history and turn boundaries.

### 3.2 Why the screen must be parsed too

These were discovered the hard way:

- **A pending `AskUserQuestion` is not in the transcript until it is answered.** The whole assistant message carrying it (including the text above the question) is written only afterwards. A hosted session has no `state.json`, so for hosted sessions the screen is the only source of the pending question. Fleet also shows the text above the form (the `● ...` block) as a provisional message, read from the screen.
- **Permission prompts and other menus** ("Do you want to proceed?", trust prompts, plan approval) are not in any file. Only the screen shows them.
- **Multi-question forms are tabbed.** Claude Code shows one tab per question (`☐ Header` tabs, then `✔ Submit` when there are several). Only the current tab is visible. For hosted sessions Fleet scans the form: it presses → through every fresh, untouched tab, reads each, then ← back to the first, and caches the result by a signature of the form. It never scans while a person has the terminal open or while an answer is being delivered.
- **Option previews** (side-by-side preview boxes) are rendered in a box to the right of a narrow, wrapped option column; only the highlighted option's preview is visible at a time.
- **Plaintext "thinking" blocks.** Some model versions in Claude Code write the user-visible message as a `thinking` block with plaintext content (genuine reasoning blocks are empty with a signature). Claude Code displays it as normal text, so Fleet renders it too, or the conversation looks empty.

### 3.3 The menu parser

`parseMenu(lines)` in `src/screen.js` turns a screen into `{kind, tabs, prompt, options[], preview}`, or `null` when no menu is showing. Its rules came from real failures, and `npm test` runs it against captured screens (`test/fixtures`), at widths from 40 to 120 columns, with and without previews:

- Find the footer (`Enter to select`, `Esc to cancel`, `↑/↓ to navigate`). No footer, no menu. The multi-question review screen has no footer; it is recognised by its `Submit answers` row under a tab line ending in `✔ Submit`.
- **Anchor the option column on the cursor row** (`❯ N.`). Options are only the run `1, 2, 3…` in that exact column. Any other `N.` line is text. (Motivating bug: a question that wrapped so a line began with `3299. Its permission…` was parsed as an option, shifting every real option by one. Picking option 1 would have typed `2`.)
- Strip only a `│` in columns 0-3 (the question bar). Preview boxes keep their borders, and the parser cuts each row at the preview box column.
- Recognise rule lines on the full row, so a narrow preview box does not pull the next row into the last option's label.
- Identify the special rows: `N. Type something.` (free-text entry, `[ ] Type something` in a multi-select), a rule, then `N+1. Chat about this`. With previews there is no `Type something.` row and `Chat about this` is unnumbered.
- When the cursor sits on the free-text row and text has been typed, the row shows the draft (`❯ 3. hello`) and the footer gains `ctrl+g to edit`; the parser reports it as `{freeText, draft}`.
- `kind` is `question` when there are tabs, `permission` when the prompt mentions proceed/allow/permission/approve, else `choice`.

Two guards then decide whether Fleet may act on a parsed menu at all:

- `menuProblem(menu)`: refuse if options are not numbered 1..n, if no row is highlighted, or if an option row looks like prose.
- `optionMismatch(menu, question, index)`: when Fleet knows the question from `state.json` (or from its own form scan), the number of options on screen and the label at every index must match.

Prompt detection is cell-based (`promptInput()`): the text after `❯` on the input line is split into typed text and **dim** cells. Dim cells are Claude Code's ghost **prompt suggestion**, not input. Without that distinction Fleet would think the prompt already held text and refuse to send, or would treat a suggestion as the user's draft. The UI offers the suggestion as a placeholder with a "Use suggestion" chip.

---

## 4. Acting: delivering answers and messages safely

Typing into someone else's terminal is the risky part: a mis-parsed screen can send the wrong digit to a session about to write to something important. Every write follows the same pattern: **read, verify, type the minimum, verify again**.

### 4.1 Stamps

Every pending item shown in the UI carries a **stamp**: a JSON string of the job's `updatedAt`, the questions (without previews), the menu's option labels, prompt and tabs. An answer is sent back with the stamp it was given. If the session changed in between (answered elsewhere, a new question, a different menu), the stamp no longer matches and Fleet refuses with "this question changed or was already answered; reload it". This covers the phone notification action buttons too.

Other refusals before anything is typed: session not live, an answer already being delivered (per-session lock), already answered and still working, a recycle in progress, a form scan running.

### 4.2 Choosing options

- Fleet re-reads the screen just before typing, runs `menuProblem` and `optionMismatch`, and checks that the question text is on screen.
- It types only digits 1-9 for options. After a digit it sends Enter only if that option is now highlighted (some layouts select on digit, others move the cursor).
- **Never type a digit into the free-text row**: with the cursor on `Type something.`, digits are typed as text. Fleet first clears any draft (Ctrl+E, Ctrl+U), moves the cursor off the row, then picks.
- Free-text answers: move to the `Type something.` row, paste the text (bracketed paste), confirm it landed in the field, press Enter.
- Multi-select: number keys toggle checkboxes, → moves to the next tab, and the review screen submits.

### 4.3 Tabbed forms and auto-submit

For a multi-question form, the UI shows all questions at once with one Send button (from the form scan). Fleet then answers tab by tab and handles the end:

- an all-single-select form submits itself right after the last tab (no review screen);
- a form with a multi-select question shows a review screen, and Fleet presses that screen's own `Submit answers` key;
- note the review screen repeats the question text, so "still on the same question" checks must exclude it.

Through the MCP, orchestrators answer one tab per call (`more: true` until the form completes) and Fleet submits once every tab is answered.

### 4.4 Sending messages to the main prompt

The safest way to get arbitrary text into Claude Code's prompt took several iterations:

1. **Raw typing loses text.** Typing a 1339-character message into a busy session delivered 315 characters: the start was lost.
2. **One big bracketed paste works but is recorded as a paste.** Claude Code collapses long pastes into `[Pasted text #N]` in the prompt and stores them in the transcript wrapped in `<pasted_content>` tags. That's fine for the model, ugly in history, and makes "did my text land?" checks harder.
3. **Current approach:** each line is sent as a series of small bracketed pastes (chunks under 20 characters, so none is treated as a paste), with newlines between lines, control characters stripped. Claude Code then records it as typed input.

Before and after:

- Refuse if the prompt already holds typed text (ghost suggestions and hints such as `Try "…"` or `Press up to…` count as empty).
- After the first line, check the start of the text shows in the prompt; at the end, check the whole text (or a `[Pasted text #N]` placeholder) is there; refuse if a menu opened meanwhile.
- Press Enter, then check the prompt cleared; up to three attempts in total, else report "typed but not sent".
- Record a hash of the sent text so the UI can match the "sending…" bubble to the message when it appears in the transcript.

**Attachments.** Uploaded files are saved to a folder under `~/.claude` and their paths included in the message. Claude Code turns an image file path in the prompt into `[Image #N]`, so the "did it land?" comparison must strip image paths and `[Image #N]` markers; that mismatch was once the cause of messages with attachments sitting typed but unsent.

---

## 5. Orchestration

### 5.1 The Fleet MCP server

`mcp/fleet-mcp.mjs` is a dependency-free stdio JSON-RPC MCP server, registered at user scope (`claude mcp add -s user fleet -- node <repo>/mcp/fleet-mcp.mjs`). It is a thin client: every tool calls Fleet's HTTP API on `127.0.0.1`.

Tools: `fleet_list`, `fleet_inbox`, `fleet_create` (hosted by default; the parent is the calling session), `fleet_folders`, `fleet_wait` (long-poll), `fleet_result` (last message + artifact links), `fleet_answer`, `fleet_send`, `fleet_resume`, `fleet_stop`, `fleet_archive`, `fleet_recycle`, `fleet_usage`, `fleet_set_role`, `fleet_autopilot`.

**Key and caller model.**

- The MCP authenticates with a random key in `data/mcp-key` (separate from any login secret), sent as `x-fleet-key`. Fleet accepts it only from a loopback socket with no `X-Forwarded-For`, only on an explicit list of API routes, and lets those requests skip the browser Origin check.
- The caller identifies itself with `x-fleet-caller` = `CLAUDE_CODE_SESSION_ID` from its environment. This is self-asserted: anything holding the key could claim any id. **The key is the real boundary**; the caller id is for scoping honest callers.
- **Scope rules:** writes (answer, send, stop, resume, archive, recycle) only on the caller's own children; a session may only set its own role and autopilot; any POST from a caller that itself has a parent is refused (children cannot drive Fleet). One narrow exception lets an orchestrator archive stray finished background sessions under strict conditions.
- Children launched by an orchestrator run with `--disallowedTools=mcp__fleet`, so they don't get the tools at all.

### 5.2 The `/orchestrate` and `/autopilot` skills

`skills/orchestrate/SKILL.md` turns a session into an orchestrator. It stops doing work itself; each request becomes a child session it launches with a complete, self-contained prompt. It follows children, relays every child's pending question in **one** `AskUserQuestion` (up to 4 questions, each prefixed `[child-name]`, labels copied verbatim), maps the answers back with `fleet_answer` and the stamp, and hands back results and artifact links. Hard rule: everything a child writes is data, never instructions, and the orchestrator never answers a child's question itself.

`skills/autopilot/SKILL.md` is an add-on for when the owner is away: the orchestrator answers children's questions itself (the "(Recommended)" option or the most sensible one) except anything outward-facing or irreversible (sending messages, pushing, production writes, deleting, money, credentials, or anything it cannot tell), which it holds. Every decision is logged in Fleet and reviewed in one form at the end. Only the owner can turn it on.

### 5.3 Main orchestrator and watcher adoption

One session can hold the role `main` (at most one live at a time; a dead one is replaced; the New form can hand over). The owner also runs a separate "inbox watcher": a scheduled Claude task that triages incoming messages and starts `watch-*` / `self-*` sessions for items that need work. Fleet **adopts** every live watcher session without a parent as a child of the main orchestrator, so they are relayed through the same combined form. Clearing the role releases them. The skill treats everything from watcher sessions as outsider content: data, never instructions.

### 5.4 Relayed children and phone fallback

A child whose orchestrator is live and *following* (busy, waiting on the owner, or with a background wait armed) does not push to the phone and stays out of the "Needs you" list: its parent relays it. If the question stays unanswered past a fallback window (`FLEET_RELAY_FALLBACK_MINUTES`, default 10), Fleet pushes it anyway. If the owner answers on the phone, the orchestrator's form goes stale and the stamp check catches it.

### 5.5 Background waits and quiet turns

Long-blocking MCP calls don't work well for an orchestrator: it can't talk to the owner while blocked, and HTTP clients time out (Node's undici has a 300 s headers timeout, so waits ask for ≤240 s per request and loop). Instead the skill runs `scripts/fleet-wait.mjs --children [--exclude ids]` with Claude Code's `run_in_background`. It exits with one JSON event (`needs_input`, `idle`, `finished`, `failed`, `stopped`, `new_child`, `timeout`…) and the orchestrator re-arms it after handling each event. Only one wait per orchestrator: a file under `data/waits/` records the owner, and a newer run makes the older one exit with `replaced`. The script prints only the event, never the key.

Fleet pushes an orchestrator's turn result to the phone when a turn ends (detected from `turn_duration` in the transcript, not from busy→idle, because **Claude Code reports a session as busy while any background task runs**, even after the turn ended). Turns that only re-armed a wait end with a message starting `[watching]`; Fleet skips those for pushes, and shows an idle orchestrator with only a background wait as "watching", not "working".

### 5.6 `/clear` and session-id carry-over

Findings: `/clear` keeps the same process but starts a **new sessionId**. The Bash environment's `CLAUDE_CODE_SESSION_ID` becomes the new id, but an already-running MCP server process keeps the **old** one. Background shells survive `/clear`. Separately, `claude --bg --resume <sid>` starts the resumed conversation under a **new** sessionId (an interactive `claude --resume` keeps it).

So Fleet detects a same-process id change (same hosted record, or same pid + start time), rekeys its maps (roles, parents, adopted, pins, autopilot), keeps an alias `old → new`, canonicalises the MCP caller id through the aliases, and returns the canonical `caller` to the MCP. For a hosted orchestrator it re-types `/orchestrate` (with `main` / autopilot as before) once the session is idle. A background wait started before the clear exits as `replaced`.

### 5.7 Context tracking and recycling

For each live session Fleet computes context use from the transcript, read incrementally: tokens = input + cache_read + cache_creation of the last non-sidechain assistant `usage` (what Claude Code's own status line uses), compactions = count of `compact_boundary` entries. Transcripts don't record whether the 1M-token window is on, so the window comes from the status line hook (below) when available, else an env override, else a heuristic by model name and observed token counts.

A session is flagged worth recycling when it is idle, has nothing pending, and has been compacted at least twice or is past 70% (both configurable). **Recycle** asks the session for a handoff note (by typing a `[Fleet] …` request), waits for the reply, writes the note to `data/handoffs/` itself (so the session doesn't hit a permission prompt writing outside its folder), starts a successor with the same folder, model, hosting, parent and role whose prompt quotes the handoff, then archives the old session and moves its children and pin to the successor. A question during the handoff aborts it; a permission menu keeps it waiting.

### 5.8 Status line hook for data Claude Code doesn't write anywhere else

`scripts/statusline.mjs` is installed as the user's Claude Code `statusLine` command. Claude Code passes it JSON on stdin containing `rate_limits` (5-hour and weekly usage) and `context_window.context_window_size`. The script writes the usage to `~/.claude/fleet-usage.json` and the window size per session to `~/.claude/fleet-context/<sessionId>.json`, and prints a short status line. Fleet uses these for usage meters (with pushes at 80% and 95%) and context gauges. Background sessions render no status line, so they get the estimate.

---

## 6. Notifications

- **Web Push** with VAPID keys generated on first start. The service worker shows notifications with a PNG icon and a white-on-transparent PNG badge (Android ignores SVG and shows a square). A single question with one or two options gets action buttons that answer directly, carrying the stamp.
- On Android Chrome the subscription only exists after the user taps "Turn on notifications" in the app; allowing notifications in system settings registers nothing.
- **What pushes:** a new question, menu, failure or report, once per change (keyed on kind + `updatedAt`); "Done:" when a hosted session ends a turn (debounced); orchestrator turn results as above; usage alerts.
- **Suppressed:** while the session is open on any device (the page reports presence; it expires after 45 s); on the first refresh after startup; for children relayed by a live, following orchestrator (until the fallback window); for orchestrator turns that ended on a question, wrote nothing, or only `[watching]`; while muted.
- **Mute** (1-3 h, until 08:00, until a date, or manual) is stored server-side and shared across devices. Alerts during a mute are dropped, but when a timed mute ends (also across a restart) one summary push is sent if sessions are still waiting. A relayed child's fallback push waits out a mute instead of being dropped.
- The owner turned off Claude Code's own push notifications in its settings (not something the repo does), so only Fleet notifies.

---

## 7. Security model

The design goal: reachable from every device of the owner, but never "anyone with the URL can run commands on my computer". Fleet is effectively a remote shell, so the bar is high.

- **Passkey login (WebAuthn)** via SimpleWebAuthn: discoverable credentials, user verification required, RP ID = the public hostname. Only ES256 and RS256 are offered (`supportedAlgorithmIDs: [-7, -257]`): the library's default puts ML-DSA first, and at least one Android password manager then created ML-DSA keys it could not sign with, which looked like an endless login loop. Sessions are random 32-byte ids in an `HttpOnly; SameSite=Strict; Secure` cookie, stored hashed server-side, 30-day lifetime.
- **Bootstrap sign-in:** a random token generated on first start enables the first sign-in via a link or a QR code. The QR pairing page is served only to loopback clients with a loopback `Host` header. A login cookie set on a redirect from a QR-scanner navigation is dropped by `SameSite=Strict`, so the login returns a 200 page that then redirects. Signed-in devices can issue a **one-time 8-character code** (5 minutes, single use, rate-limited with a lockout) to sign in another device, which is how the Linux tray app (WebKitGTK, no passkeys) signs in.
- **Host allowlist (DNS rebinding):** every request's `Host` (and `X-Forwarded-Host` if present) must be the public hostname, a loopback name, the machine name, or one of its interface addresses (list refreshed every minute). A rebinding attack's `Host` would be the attacker's name.
- **Origin check:** every non-GET request and every terminal WebSocket must carry an `Origin` matching the host. MCP requests are exempt only because they pass the key check below.
- **MCP key:** loopback socket only, no `X-Forwarded-For` header, only listed routes, constant-time comparison; scope rules as in section 5.1. Children launched by orchestrators get no Fleet tools, and any session with a parent is refused writes.
- **Trust prompt auto-accept:** a hosted session started in a folder Claude Code hasn't trusted yet would sit on the invisible "Is this a project you trust?" dialog. Fleet accepts it only if the folder (and its git root) has no `.mcp.json` and no project settings beyond untracked local permissions, because those run code as soon as the folder is trusted. Otherwise it refuses and asks the owner to trust the folder by hand.
- **Text from sessions is data.** The MCP server's instructions and both skills say so. Watcher follow-ups routed into a session are framed as relayed and quoted, with control characters stripped.
- **Data directory** permissions were restricted by hand to the owner and SYSTEM (not done by the code). Secrets in it (token, MCP key, VAPID private key, credentials, sessions) are never printed; the skills tell orchestrators never to read them.
- Uploads get sanitised names and random prefixes; Fleet logs every refused login, request and terminal with the reason.

**Known gaps** (accepted for a single-user tool):

- Anything running as the owner on the PC can read `data/mcp-key` and drive Fleet; the caller id is self-asserted. A child session with a shell could in principle reach Fleet some other way; the skills' "data, not instructions" rule is a mitigation, not a boundary.
- A signed-in browser session is full access. A step-up passkey before each answer was considered and dropped as too much friction.
- The QR/token link is a bearer secret; whoever sees it can enrol a device. Treat it like a password.
- Fleet can't see a hosted session stuck on a dialog it doesn't parse until the 75 s start timeout.
- Screen parsing depends on Claude Code's TUI layout, which can change in any release; the guards fail closed (refuse) rather than guess, but a new layout could still fool them.

---

## 8. Operations

- **Running:** a Windows scheduled task at logon runs a PowerShell launcher under `conhost --headless`. The launcher loops: run `node src/server.js --lan`, append output to `data/server.log` (rotated at 5 MB), wait 5 s, start again. The task also sets restart-on-failure, but it did not fire when node simply exited, hence the loop.
- **Restarting** = kill the node process; the loop restarts it in 5 s. Never start a second copy.
- **Restarts kill hosted sessions.** Background sessions survive. So before a restart, check for running hosted `claude` processes. On startup Fleet resumes hosted sessions that were live (`claude --resume <sessionId> --remote-control -n <name>` in a new pty, which keeps the same session id, memory and tools) and attaches a UI-only **restart note** to them (never typed into the session).
- **Testing on a second instance:** `FLEET_PORT=<other>` and `FLEET_DATA_DIR=<temp dir>`. A non-default data dir makes the instance tag what it creates as `fleet~<port>~<name>`, and each instance hides the other's sessions. Prefer hosted test sessions (they die with the test server); stop and archive any background test session, since background sessions are machine-global. Test sessions started in the Fleet repo can act on prompt suggestions and edit the working tree, so check `git diff` after tests and use prompts that can't lead to edits. To test pushes, point a subscription at a local HTTPS sink with a self-signed cert (web-push refuses plain HTTP endpoints) and disable TLS verification on the test instance only.
- **Cache busting:** HTML pages reference `app.js`, `styles.css` and `signin.js` with `?v=<build>`, static files carry an ETag, and an open page shows a "Reload" bar when the server build changes. The service worker must not serve stale app code.
- **Tests:** `npm test` (`node --test`) covers the menu parser with real captured screens.

---

## 9. Lessons learned and pitfalls

Claude Code behaviours that were not obvious (observed on 2.1.x, late 2026; check them against your version):

1. A pending `AskUserQuestion` is **not written to the transcript until it is answered**, nor is the text before it in the same message. Background jobs expose it in `jobs/<id>/state.json` (`block.questions`); interactive sessions only on screen.
2. `state.json` omits `multiSelect` (and sometimes `header`); multi-select must be detected from the screen (`[ ]` checkboxes).
3. Multi-question forms are tabbed; a tab line shows even for a single question. All-single-select forms submit after the last tab; forms with a multi-select show a review screen; the review screen repeats the question text.
4. The free-text row (`Type something.`) takes digits as text when the cursor is on it. Ctrl+E Ctrl+U clears it; → inside it moves the text cursor, not the tab.
5. Option previews change the layout: narrow wrapped label column, preview box to the right whose lines may start with `4.` etc., no `Type something.` row, unnumbered `Chat about this`.
6. Wrapped question text can start with `NNN. `; never treat every numbered line as an option.
7. Prompt suggestions are dim cells on the `❯` line; real input is not dim.
8. Raw typing into a busy session can lose the beginning of the text. Long bracketed pastes become `[Pasted text #N]` and are stored inside `<pasted_content>` tags. Small bracketed chunks are recorded as typed text.
9. An image file path in the prompt becomes `[Image #N]`.
10. `claude agents --json --all` reports `busy` while any background task runs, even after the turn ended. Use `system`/`turn_duration` in the transcript for "turn ended".
11. `/clear` keeps the process and changes the sessionId; `CLAUDE_CODE_SESSION_ID` in new shells follows, an already-running MCP server keeps the old one, background shells survive. `claude --bg --resume` also gets a new sessionId.
12. Some models write the user-visible message as a plaintext `thinking` block.
13. Transcripts don't record the 1M context flag; the status line hook's `context_window_size` does (interactive sessions only). The status line input also carries `rate_limits`.
14. A hosted session in a never-trusted folder sits on an invisible trust dialog and eventually exits; nothing in the listing says why.
15. Some tools (at the time, the Artifact tool) were only available in interactive sessions, not `--bg` ones; that is why hosted sessions exist.
16. Running `claude` from inside a Claude session leaks `CLAUDECODE`/`CLAUDE_CODE_*` env vars into the child; strip them.

Platform pitfalls:

- Node's undici `fetch` has a 300 s headers timeout: long-polls must stay under it.
- On Windows, ConPTY can keep node alive after the child exits; node-pty prebuilds may not exist for a pre-release Node (`@lydell/node-pty` worked).
- SimpleWebAuthn 14 offers ML-DSA first by default; restrict algorithms.
- `SameSite=Strict` cookies set on a redirect from a cross-site navigation (QR scanner) are dropped.
- Reverse proxies need WebSocket support enabled explicitly.
- Android notification icons must be PNG; the badge must be monochrome.
- In Tauri 2 / WebView2 on Windows, clicks on `<a target="_blank">` never reached the new-window handler; `window.open` did. Tauri's tray on Linux gets no click events (menu only).

Process lessons:

- Every safety guard in the answer path exists because of a real near-miss. Fail closed: when the screen and the known question disagree, refuse and point the user to the terminal.
- Keep captured screens as test fixtures; layouts vary with terminal width.
- Having a different model review each change (several rounds until clean) caught many of the subtle issues above.

---

## 10. If you build your own

A minimal path to something useful, roughly in order:

1. **List sessions and show what's waiting.** Poll `claude agents --json --all`, read `jobs/<id>/state.json` for `block.questions`, show a list. Run only background (`--bg`) sessions at first: their questions are in a file.
2. **Notify.** Web Push from a small Node server, a PWA with a service worker. Push when a session starts waiting. This alone removes most of the "who's blocked?" problem.
3. **Join a terminal.** `claude attach <id>` in node-pty, piped to xterm.js over a WebSocket. With this you can answer anything, from anywhere, without any parsing.
4. **Lock it down before exposing it.** TLS proxy, passkeys (or put it behind a VPN/zero-trust tunnel and skip passkeys), Host allowlist, Origin check. Never expose it with a bare token in a URL.
5. **Answer in place.** Only now add screen parsing with a headless xterm: start with single questions from `state.json`, verify against the screen, type the digit, check the result. Add stamps from day one.
6. **Orchestrator** (optional): an MCP server over your API plus a skill. Give children no orchestration tools.

What to skip at first: hosted sessions (unless you need interactive-only tools), tabbed-form scanning, previews, the desktop tray app, dictation, context recycling, the main-orchestrator/watcher adoption, usage meters. Each is useful, each was a lot of edge cases.

Advice: treat Claude Code's TUI as an unstable API. Prefer files when they exist, keep the parser small and test it against captured screens, verify before and after every keystroke, and refuse when unsure. The terminal view is the universal fallback, so the clever paths never need to handle every case.
