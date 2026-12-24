---
description: "api — the ops export, the phone mode, Claude Code's status files, the working time. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.{export,links,outside,transcript,waits}.ts"
  - "api/src/features/remote/**"
  - "api/src/server.ts"
  - "api/src/seed/demo.waits.ts"
  - "api/test/remote/**"
  - "api/test/sessions/sessions.{background*,export*,outside*,permission*,transcript,waits*,worked*}.test.ts"
---

# api — the ops export and Claude Code's status files

- **The export folder:** `SELO_OPS_DIR`, else `CLAUDE_CONFIG_DIR/selo`, else `~/.claude/selo`, written by the plugin's hooks. Selo Ops writes only two things there, each to a `.tmp` then renamed (`session` BR-32, BR-33, ops-export §9):
  - `remote.json` (phone mode, `settings` BR-06), always with `waitSeconds: 86370`, the longest wait the hook accepts (an older one reads it as 570). `prepare` runs from `server.ts` at start, never `createApp`.
  - `answers/{stamp}.json`, only for a UUID stamp whose `pending/` file its hook still holds; `{stamp, release: true}` gives Claude Code's dialog back. The hook's sweep removes an answer without its pending file.
- **The purge** (`purgeOpsExport`, `server.ts` alone, at start then every 24 h) works on files the hooks also write:
  - `endStaleLiveSessions` (`session` BR-66): `live` files no live status file names, over 7 days old; rewritten from the raw JSON, every other key and the mtime kept, skipped when the mtime, size or inode changed meanwhile.
  - `pruneDeadProjectFiles` (`project` BR-10): the folder gone (`ENOENT`, `ENOTDIR`; any other stat failure counts as present) and no write for 24 hours.
- **The reader** keeps each file parsed until its mtime, size or inode changes: what it returns is never mutated. `oncePerTurn`: a test that writes a file after a read waits a turn; every request but a `GET` starts in a turn of its own.
- A project file whose folder is gone goes to `goneProjects`, out of `projects`: only the sessions list and the stats read it.
- **Status files** (`{CLAUDE_CONFIG_DIR or ~/.claude}/sessions/*.json`) hold what nothing else does: `hostSessionId` (the desktop app's `local_<uuid>`, `claude://claude.ai/epitaxy/{id}`); for `kind: "bg"`, `jobId` and `bridgeSessionId` (`claude://claude.ai/code/{id}`, `session` BR-25). The file goes with its process, so both are kept in `session_links`, a launched session's at once.
- **Sessions outside selo:** a live `pid` with no export file; the transcript's last 256 KB, its context size read backwards up to 4 MB (`session` BR-45), the repository read from `.git`, no git process. A permission wait's tool comes from the transcript too, for any open session.
- **Working time** (`workedMs`, `workingSince`, `session` BR-103, `createWorkedTimeReader`): each transcript read whole once, then its new lines. The time before a main line counts unless that line is a prompt, the result of `AskUserQuestion` or `Yield`, a permission decision, or one Claude Code wrote itself (`<synthetic>`, a killed call's result).
