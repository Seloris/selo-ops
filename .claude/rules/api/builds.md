---
description: "api — the rebuild on landing's state and the update offered. Use when changing the files it covers."
paths:
  - "api/src/features/builds/**"
  - "api/src/features/health/**"
  - "api/test/builds/**"
  - "api/test/health/**"
  - "api/src/seed/demo.update.ts"
---

# api — the rebuild on landing's state and the update offered

- The rebuild on landing's state (`app` FR-22, `src/features/builds/`): `GET /v1/builds/pending` reads `REBUILD_STATE_FILE`, else `scripts/rebuild-dist.mjs`'s `.claude/local/rebuild-state.json` of this checkout, on each request, its `pending` targets only: `api`, `web`, `desktop`, then `plugins`, the selo plugins' failed update (`project` BR-43), always `failed`, its `exitCode` 0 or null possible since the versions installed afterwards decide; absent, unreadable or a malformed entry reads as nothing pending. The update offered (`app` FR-27 to FR-29, `desktop` FR-10): `/health` adds `built: { api, web, installer }`, each MAJOR.MINOR or null, from the same state file's `versions` and the newest `Selo Ops_{M}.{m}.{p}_*.msi` of `distDir` (this checkout's `dist/`) by numeric version, any other file ignored; `GET /v1/builds/changelog` gives `{ text }`, this checkout's `.planning/changelog.md` (empty when missing); `POST /v1/builds/restart` starts `SELO_DESKTOP_EXE` (set by the desktop app on its « Build » launch) detached with `--restart` and answers `202` once it started, `409 api_restart_unavailable` without it, `502 api_restart_failed` when it fails to start (`builds.restarter.ts`). Tests use a fake restarter and the demo none: neither ever starts the desktop program. The demo seeds its own state file (the next minor for the API, the interface and the installer), an empty installer and a changelog in its temporary folder (`src/seed/demo.update.ts`), read by the real readers; `REBUILD_STATE_FILE` still overrides its state file.
