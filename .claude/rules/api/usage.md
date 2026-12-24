---
description: "api — the usage quotas, the quota guard, a session waiting for its reset. Use when changing the files it covers."
paths:
  - "api/src/features/usage/**"
  - "api/src/features/sessions/sessions.quotawait.ts"
  - "api/test/usage/**"
  - "api/test/launches/launches.quota.routes.test.ts"
  - "api/test/sessions/sessions.quotawait.routes.test.ts"
---

# api — the usage quotas and the quota guard

- **`GET /v1/usage`** (sessions-live FR-104) reads Claude's undocumented `GET https://api.anthropic.com/api/oauth/usage`, with the token of `{CLAUDE_CONFIG_DIR or ~/.claude}/.credentials.json` read on each call, never kept, refreshed, written, logged nor served. A failure of any kind is never an error: the windows last read are given again, one past its reset time null. Claude is asked at most once every 5 minutes (`USAGE_CACHE_MS`), a failure kept as long, concurrent reads sharing the call.
- **The guard** (`session` BR-68, `settings` BR-19): `usage.hold()` is the window at or above « Seuil de quota » (`quotaThreshold`, 90 by default), the one resetting last when both are (`quotaHoldOf`). `usage.assertBelow()` throws `409 quota_near` in `launches.launch` (every start) and before a research is written, unless the person's « lancer quand même » (`isQuotaOverride`).
- While it holds, the watch sends no queued reply nor event and starts nothing, all kept queued; the person's own reply and `…/queue/send` are not held.
- **A session stopped by the limit** (`session` BR-116, sessions-live FR-254, `sessions.quotawait.ts`): a run « Arrêtée » on `rate_limit` that Selo Ops can resume is served `state: "working"` with `quotaWait: {resetsAt}` (null while no window is known at its limit, `UNDECIDED_MS` at most).
  - Whoever reads a `Session`'s state needs nothing more; what reads the export itself asks `quotaWaits.isWaiting(id)`, what writes to a session `waitsForReset`.
  - The reply queue's tick calls `settle` before what holds its sends: a minute after the reset, one reply opening with `QUOTA_RESUME_TITLE`, the queued messages after it.
  - `isOver` (`quotaResumes`) closes it for good on that run: sent, cancelled, stopped, archived, closed, or its ticket launched again.
- Tests: a fake reader (`answerUsage`, `usageReads`), an injected `fetch` and credentials for the real one; the demo fixed shares: never Claude.
