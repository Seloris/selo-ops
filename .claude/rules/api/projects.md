---
description: "api — a project: its home, adding one, its selo update, its settings. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.{add,basebranch,folders,home,manifest,planning,probe,repository,routes,scanner,schema,scratchpad,service,settings,setups,table,update}.ts"
  - "api/test/projects/projects.{manifest,routes}.test.ts"
  - "api/test/projects/projects.{add,basebranch,detached,folders,scratchpad,settings,update}.routes.test.ts"
  - "api/test/projects/projects.folders.service.test.ts"
  - "api/test/projects/projects.setups.{routes,steps}.test.ts"
  - "api/src/seed/demo.setups.ts"
  - "api/src/seed/demo.settings.ts"
---

# api — a project

Elsewhere: `landings.md`, `cleanup.md` (« Nettoyer »), `test-queue.md`, `prs.md` (PRs, Journal).

- **A detached project** (`project` BR-21, BR-22, `projects.home.ts`): read and write every selo file (`selo.yaml`, `.planning/…`, `VERSION`) through `seloPath`, and run its git in `seloHome` (the companion repository); `.planning/…` through `planningHome` (`planning: project`, BR-41: the checkout's root, no `Code:` mapping). The Journal gives a companion commit the project's commit of its last `Code:` line (`commitsOf`).
- **Adding one** (`project` BR-30, BR-31, `projects.add.ts`): every refusal before any write; `409 already_listed` when a listed checkout has the same git common dir. `git init` is the one write of `sessions.git.ts`' runner here. `launches.launchSetup` is the one launch outside a project's checkouts. What it needs on the machine is checked first, `409 prerequisites_missing` (`prerequisites.md`). A project already in the mode chosen is scanned by the installed selo-feed instead, `SELO_OPS_DIR` set to this API's export.
- **Choosing a folder** (`project` BR-74, BR-75, `projects.folders.ts`, `GET /v1/folders`): no `path` lists the folder proposed for a new project, an empty one Windows' drives. A `\\…` path but `\\?\{letter}:\` is refused before any access, and a link to a share left out unfollowed: a foreign page can send a GET it cannot read. A drive, a link or a proposed folder that does not answer in 1 s counts as absent. `homeDir` has no default in `createApp`: only `server.ts` gives the person's.
- **An add followed** (`project` BR-76, BR-77, `projects.setups.ts`, `/v1/project-setups`): `app_settings`' `projectSetups` keeps the folder, mode and session alone; `setupStepsOf` gives the steps from the facts of the moment, `setupSessionOf` the session followed.
  - `hold` gives a folder to one add or one resume at a time; the follow is written after `git init`, before the launch, and undone with it, but on `folder_not_trusted`, which keeps the parent folder proposed too.
  - `reply` still going (`canReply`) → the session resumed; else a new setup, its prerequisites and Claude Code's trust checked as the add's, never once the manifest is written (`409 commit_left`).
  - Nothing followed: no session read, no git. A folder is asked through `createDiskProbe` (`projects.probe.ts`, 1 s), since these steps are polled; only a detached one's home is read synchronously, after its folder answered.
- **Its selo update** (`project` BR-44, `projects.update.ts`, `POST …/selo-update`): « running » follows a landing's own rule (`isRunningSession`), the plugin is the install a session there would load (`pluginOf`).
- **Its settings** (`project` BR-32, `projects.settings.ts`), read on each request: each part has its own error, never a `502`. `companion_unreadable` when `.selo/` has no `.git` of its own, since git would read the project's repository. The remote's userinfo (`user:token@`) is stripped. `localSettingsOf` says whether git ignores `.claude/settings.local.json` (`settings` BR-10).
- Tests: real folders and repositories, this repository's `plugins/selo-feed` as the install (a stand-in for `add`), the machine's global ignore list set aside. The demo's scanner does nothing.
