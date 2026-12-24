---
description: "api — the rebuild on landing's state and the update offered. Use when changing the files it covers."
paths:
  - "api/src/features/builds/**"
  - "api/src/features/health/**"
  - "api/test/builds/**"
  - "api/test/health/health.routes.test.ts"
  - "api/src/seed/demo.update.ts"
---

# api — the rebuild on landing's state and the update offered

- `GET /v1/builds/pending` (`app` FR-22) reads `REBUILD_STATE_FILE`, else this checkout's `.claude/local/rebuild-state.json`, on each request; absent, unreadable or malformed reads as nothing pending. Its `plugins` target (the plugins' failed update, `project` BR-43) is always `failed`, its `exitCode` 0 or null possible: the versions installed afterwards decide.
- `/health`'s `built` (`app` FR-27 to FR-29, `desktop` FR-10): the state file's `versions`, and the newest `Selo Ops_{M}.{m}.{p}_*.msi` of `distDir` by numeric version.
- `POST /v1/builds/restart` starts `SELO_DESKTOP_EXE` (set by the desktop app on its « Build » launch) detached with `--restart`; `409 api_restart_unavailable` without it.
- Tests use a fake restarter, the demo none: neither ever starts the desktop program. The demo's files are read by the real readers, `REBUILD_STATE_FILE` still overriding its own.
