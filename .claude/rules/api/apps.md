---
description: "api — the apps launcher. Use when changing the files it covers."
paths:
  - "api/src/features/apps/**"
  - "api/test/apps/**"
---

# api — the apps

- The apps (`apps` FR-01 to FR-06, `src/features/apps/`) hold no run logic: `GET /v1/apps` reads the servers service's `list()` and keeps, on each project's base checkout, the servers whose manifest component has `kind: front` (the manifest's `kind` and `needs`, read by `runner.manifest`); a start or a stop calls the servers service's own `start` and `stop` on the base checkout (their checks, refusals and `session_server` confirmation), the start naming the needs that do not run, the stop the needs no other running component of the checkout needs. A demo run or a server « Lancé ailleurs » is locked (`409 server_locked`). Settings (shown, name, description) in `app_settings`' `apps`, by project id then component; a project whose manifest was read drops its gone apps' settings at read, one that failed keeps them. Tests reuse `ctx.servers` and `test/servers/servers.fixtures.ts`.
