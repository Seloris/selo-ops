---
description: "api — the usage quotas and the quota guard. Use when changing the files it covers."
paths:
  - "api/src/features/usage/**"
  - "api/src/features/launches/**"
  - "api/test/usage/**"
  - "api/src/features/sessions/sessions.service.ts"
---

# api — the usage quotas and the quota guard

- The usage quotas (sessions-live FR-104, `src/features/usage/`): `GET /v1/usage` gives the 5-hour and weekly windows of Claude's undocumented `GET https://api.anthropic.com/api/oauth/usage` (`Authorization: Bearer {claudeAiOauth.accessToken}`, `anthropic-beta: oauth-2025-04-20`), the token read from `{CLAUDE_CONFIG_DIR or ~/.claude}/.credentials.json` on each call to Claude, never kept, refreshed, written, logged nor served; an expired `expiresAt`, a missing or unreadable file, a non-200, a network error or another shape is never an error: the windows last read are given again, one past its reset time null, both null when none was read. The service asks Claude at most once every 5 minutes (`USAGE_CACHE_MS`, an unavailable answer kept as long, concurrent reads sharing the call). The quota guard (`session` BR-68, `settings` BR-19): `usage.hold()` gives the window at or above « Seuil de quota » (`app_settings`' `quotaThreshold`, 90 while never set), its reset time not passed, the one resetting last when both are (`quotaHoldOf`), served as `GET /v1/usage`'s `hold`; `usage.assertBelow()` throws `QuotaNearError` (`409 quota_near`, the hold as the problem's `quota` member), called by `launches.launch` (every start, unless the input's `isQuotaOverride`, which `POST …/sessions`, `…/landings/{worktree}/launch` and `…/landings/train` take from the person's « lancer quand même ») and by a research's ask before it is written; a queued research left « En file » by a held start is started by a later tick; the watch's tick sends no queued reply, no orchestrator or dev agent event (`eventSender`'s `isHeld`) and starts or sends nothing to the bug monitor while held, all kept queued; the person's own reply and `…/queue/send` are not held. Tests use a fake reader (`answerUsage`, `usageReads`), and an injected `fetch` and credentials for the real one; the demo a fake with fixed shares (42 % and 60 %, below the default threshold): never Claude.
