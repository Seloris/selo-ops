---
description: "api — the watch and the web push. Use when changing the files it covers."
paths:
  - "api/src/features/push/**"
  - "api/src/server.ts"
  - "api/test/push/**"
---

# api — the watch and the web push

- `server.ts` alone runs the timers (never `createApp`, never the demo, LifeOS's reminders aside: `lifeos.md`): `app.pushWatch()`'s tick every 5 s over the list of `GET /v1/sessions`; tests call `tick()` by hand. That tick also runs the dev agents, then the orchestrators' events, the queue, the bug monitor and the reviews: a send is not awaited by it.
- What lands, frees or removes a worktree (`worktreeSweep`, `autoLanding`, `testQueue`, every 10 s) runs only in Selo Ops' base checkout (its `.git` a folder): a worktree's dev API has its own data, and two APIs would land the same entry.
- Web push (`app` FR-15, `push.pusher.ts`): the VAPID keys are in `app_settings`, generated on first need: they live and die with `.data/pglite`. A generic `mailto:` subject. Tests and the demo use a fake pusher: never a real push service.
