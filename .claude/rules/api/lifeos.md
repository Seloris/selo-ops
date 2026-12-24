---
description: "api — LifeOS: Areas, projects, to-dos, reminders, favourites, the notes' git vault. Use when changing the files it covers."
paths:
  - "api/src/features/life/**"
  - "api/test/life/**"
  - "api/src/seed/demo.life.ts"
---

# api — LifeOS

- Days and reminder moments are the machine's local time (`life.dates.ts`), never UTC.
- **A reminder** (`life` BR-03) raises once per occurrence (`remindedFor`) through `push.remind`, to every device whatever the notify choice; a failed centre entry throws there and leaves `remindedFor` unset, so that the next tick retries. `lifeReminders.tick()` runs from `server.ts` and from the demo (its fake pusher), never `createApp`.
- A repeated to-do's check takes `fromDueDate`, the due date the person saw, and moves only while it still matches.
- **The vault** (`life.vault.ts`, `settings` BR-37), in `app_settings`' `lifeVault`: its `LifeOS` and `Artefacts` folders are made before any read or write (`layOut`). Only a stored vault without `isLaidOut` and with no `LifeOS` gets its markdown moved into it (one commit, through the dot folder `.lifeos-move` renamed at the end, `life` BR-10); one saved through `PATCH /v1/settings` is never rearranged.
- **A note** is addressed by its path relative to `LifeOS`, checked inside it, markdown, outside dot folders, a regular file; notes are read on each request, no index.
- **Every write runs one at a time** (`serial`), the sync's rebase included.
- **Its git** (`execFile`, no shell, `GIT_TERMINAL_PROMPT=0`) runs at the vault's top: `add -A` of the markdown pathspec alone, then a commit; a refused one sets the sync `failed` and stops the sync before its push. The sync (`vaultSync.tick()`, every 10 minutes from `server.ts` only, never the demo): commit, `fetch`, `rebase --autostash` (a conflict aborted, state `conflict`), `push origin HEAD`, never `--force`.
- An Area's or project's folder moves before its database row changes: `409 folder_exists`, `folder_busy` (one Windows holds). A deleted one's notes go to `LifeOS`, one whose title it holds staying in place.
- Tests: temporary repositories, a local bare `origin`, a local identity, no signing, no hooks: never GitHub.
