---
description: "api — a project: its home, adding one, its selo update, its settings. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.{add,basebranch,home,manifest,planning,repository,routes,scanner,schema,scratchpad,service,settings,table,update}.ts"
  - "api/test/projects/projects.{manifest,routes}.test.ts"
  - "api/test/projects/projects.{add,basebranch,detached,scratchpad,settings,update}.routes.test.ts"
  - "api/src/seed/demo.settings.ts"
---

# api — a project

Elsewhere: `landings.md`, `cleanup.md` (« Nettoyer »), `test-queue.md`, `prs.md` (PRs, Journal).

- **A detached project** (`project` BR-21, BR-22, `projects.home.ts`): read and write every selo file (`selo.yaml`, `.planning/…`, `VERSION`) through `seloPath`, and run its git in `seloHome` (the companion repository); `.planning/…` through `planningHome` (`planning: project`, BR-41: the checkout's root, no `Code:` mapping). The Journal gives a companion commit the project's commit of its last `Code:` line (`commitsOf`).
- **Adding one** (`project` BR-30, BR-31, `projects.add.ts`): every refusal before any write; `409 already_listed` when a listed checkout has the same git common dir. `git init` is the one write of `sessions.git.ts`' runner here. `launches.launchSetup` is the one launch outside a project's checkouts. What it needs on the machine is checked first, `409 prerequisites_missing` (`prerequisites.md`). A project already in the mode chosen is scanned by the installed selo-feed instead, `SELO_OPS_DIR` set to this API's export.
- **Its selo update** (`project` BR-44, `projects.update.ts`, `POST …/selo-update`): « running » follows a landing's own rule (`isRunningSession`), the plugin is the install a session there would load (`pluginOf`).
- **Its settings** (`project` BR-32, `projects.settings.ts`), read on each request: each part has its own error, never a `502`. `companion_unreadable` when `.selo/` has no `.git` of its own, since git would read the project's repository. The remote's userinfo (`user:token@`) is stripped. `localSettingsOf` says whether git ignores `.claude/settings.local.json` (`settings` BR-10).
- Tests: real folders and repositories, this repository's `plugins/selo-feed` as the install (a stand-in for `add`), the machine's global ignore list set aside. The demo's scanner does nothing.
