---
description: "api — the apps launcher. Use when changing the files it covers."
paths:
  - "api/src/features/apps/**"
  - "api/test/apps/**"
---

# api — the apps

- The apps (`apps` FR-01 to FR-06) hold no run logic: the servers whose component is `kind: front`, on each base checkout; a start or a stop is the servers service's own, with its checks, refusals and confirmation, the needs added on a start, those nothing else needs on a stop. A demo run or a server « Lancé ailleurs »: `409 server_locked`.
- Settings (`app_settings`' `apps`): a project whose manifest was read drops its gone apps' settings, one that failed keeps them.
- **A frame** (`GET …/frame`, FR-07) reads the app's `X-Frame-Options` and `frame-ancestors`; no answer counts as embeddable. A refusing app started by Selo Ops on a loopback URL gets a `proxyPort` (`apps.proxy.ts`), one proxy per app origin on `127.0.0.1:0`:
  - it refuses a non-loopback Host (403), drops `X-Frame-Options`, and allows the loopback's pages alone (`PROXY_FRAME_ANCESTORS`); WebSocket upgrades and redirects to the app stay inside it;
  - it reads the app again at most every 2 s (`recheckMs`, 0 in tests) and closes once it no longer runs as Selo Ops' (403 first), never serving another server on the port;
  - the front frames it on its own loopback hostname.
- Tests: `ctx.servers`, `test/servers/servers.fixtures.ts`, a real HTTP server on the loopback; `createApp({ appFrameProxies })`.
