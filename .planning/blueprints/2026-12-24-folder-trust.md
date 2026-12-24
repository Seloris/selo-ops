# Folder trust: a project added, or launched in, without a terminal

Pages: `projects`, `sessions-live` · Domain: `project`, `app` · Components: `api`, `web`

## Verified first (2026-12-24, Claude Code 2.1.358, Windows 11): full scope
- Setup: a throwaway git repository in the temp folder, a fresh `CLAUDE_CONFIG_DIR` with no sign-in, `claude --bg "say ok"` with no terminal, `projects` of `{CLAUDE_CONFIG_DIR}/.claude.json` rewritten before each run; the person's own configuration untouched, sessions stopped, folders deleted.
- No key, or the parent folder's key alone → exit 1, « Workspace not trusted. Run `claude` in {folder} once and accept the trust prompt, then retry. »; so with Selo Ops' own launch options.
- `projects["C:/…/repo"].hasTrustDialogAccepted: true` → exit 0, `backgrounded · f6cf7a24`; the refusal is lifted, with Selo Ops' launch options too. The session then stops on « Not logged in · run /login »: trust is checked before the sign-in, so the proof on the refusal is complete, but no model turn ran.
- The key must be the path as the disk writes it, with `/`: the same path with `\`, in lower case or with a lower-case drive is refused; a launch from a lower-case folder is accepted. A subfolder of the repository, and a worktree (its main checkout's key or its own), are covered; a repository nested in a trusted plain folder is not.
- Claude Code writes that file through a temporary file renamed, under a lock folder `.claude.json.lock`; a key added while its sessions ran was still there after they wrote and stopped.
- https://code.claude.com/docs/en/permissions, « What runs before you trust a folder »: « trust it by hand: set `projects["<path>"].hasTrustDialogAccepted` to `true` in `~/.claude.json`, where `<path>` is the repository root, or the folder itself outside a repository »; « Before you trust a repository you didn't write, read each `.claude/` folder and `.mcp.json` file in it, including those in subdirectories. » https://code.claude.com/docs/en/errors, « Workspace not trusted when dispatching a background session »: the same message, and trust never saved for the home folder. Nothing read forbids writing the key.

## Spec delta
- project ~ BR-30 — « …or a folder whose repository Selo Ops already lists as a project (BR-01) is refused with its reason, nothing written. » → « …or a folder whose repository Selo Ops already lists as a project (BR-01) is refused with its reason, nothing written; a setup that does not start undoes the folder or the `git init` made for it, except in a folder Claude Code does not trust (BR-65), where both are kept so that the person resumes from there. »
- project ~ BR-31 — « a folder with no selo manifest gets a setup session (`session` BR-24) running `/selo-flow:setup` » → « a folder with no selo manifest gets, once Claude Code trusts it (BR-65), a setup session (`session` BR-24) running `/selo-flow:setup` »
- project + BR-65 — Before it launches a session, Selo Ops reads in Claude Code's own configuration whether Claude Code trusts the root of the folder's git repository (for a worktree, its main checkout's root or its own), under its path as the disk writes it; a folder not trusted is refused as such, whoever asks, before anything is started or archived, a trusted parent folder never counting; a configuration missing or unreadable lets the launch go, and Claude Code's own refusal (« Workspace not trusted ») is then said the same way.
- project + BR-66 — Trust is written only on the person's click on « Faire confiance » (`app` FR-47), for that repository's root alone, never a parent nor the home folder: that one mark changes in Claude Code's configuration as read just before, everything else in it kept, a write of Claude Code at the same moment never lost, and it is read back after; a configuration missing, unreadable, of an unknown shape or held by another program is left as it is and the person is sent to « Ouvrir Claude Code ici »; no launch, no start of Selo Ops' own and no tool given to an agent (`session` BR-76) ever gives trust.
- app + FR-47 — « Faire confiance à ce dossier ? » shows the full path of the repository's root, what trust allows (« Claude Code pourra y lire, modifier et exécuter ; les hooks, serveurs MCP et règles d'autorisation du projet s'appliqueront. »), then what its root's Claude Code settings and `.mcp.json` declare (hooks, commands run by the settings, MCP servers, allow rules, the default permission mode, extra folders, environment variables by their name alone, plugins, or « Rien de déclaré à la racine », a file that cannot be read said so) and « Les sous-dossiers peuvent en déclarer d'autres. »; nothing is preselected and Entrée alone never trusts; « Faire confiance » records it (`project` BR-66) then starts again what was refused; « Ouvrir Claude Code ici » opens on Selo Ops' machine a terminal window in that folder with Claude Code's own dialog, or gives the command to copy where it cannot, then « Réessayer »; « Annuler » gives no trust and starts nothing.
- app + FR-48 — While a launch refused for trust (`project` BR-65) waits since Selo Ops started, asked by an agent, by Selo Ops itself or from a place that does not open FR-47's step, every page shows under the header, or at its top where the page hides the header (`sessions-live` FR-37, FR-58, `projects` FR-10), in amber, « Lancement refusé : Claude Code ne fait pas confiance à {dossier} » with « Voir », which opens that step (trusting there starts nothing again), and « Masquer », after which the same launch tried again never shows it back, another one does; it goes once the folder is trusted or no longer there.
- projects ~ FR-29 — « a refusal or a failure keeps the window and its text, its reason under the field. » → « a folder Claude Code does not trust turns the window to « Faire confiance à ce dossier ? » (`app` FR-47), which then goes on with the same add; closed there, the window's toast says the folder is kept and can be added as « Dossier existant »; any other refusal or failure keeps the window and its text, its reason under the field. »
- sessions-live ~ FR-62 — « a start that fails (Claude Code not found, an error, the CLI mode turned off meanwhile) keeps the recap open with the error above « Lancer ». » → « a folder Claude Code does not trust opens « Faire confiance à ce dossier ? » (`app` FR-47) over the recap, which then launches it; any other start that fails (Claude Code not found, an error, the CLI mode turned off meanwhile) keeps the recap open with the error above « Lancer ». »
- sessions-live + FR-255 — An agent's start or reset (FR-103) refused because Claude Code does not trust its folder (`project` BR-65) opens « Faire confiance à ce dossier ? » (`app` FR-47), which then starts that agent.

## Business decisions
- When does the step come for a new folder? → after Selo Ops created it and ran `git init`, before any launch (the mark is keyed on the path on disk; a person who declines keeps the folder, as decided)
- What does the person trust from a subfolder or a worktree? → the repository's root, shown in full (Claude Code keys trust there; the whole repository is covered)
- Which launches open the step? → the add, « Nouvelle session » and an agent's row; every other one (ticket, landing, research, recreation) says the reason in French, the step one click away in the header's notice
- How is the person told of an agent's refused launch? → that header notice, no push; the agent gets `folder_not_trusted`, told that only the person can trust, in Selo Ops
- What does the step list? → the four kinds asked, plus the settings' commands and extra folders, as Claude Code's own dialog does (a list without them would reassure wrongly)

## Technical defaults
- Configuration file → `{CLAUDE_CONFIG_DIR}/.claude.json` when set, else `~/.claude.json`, a required dependency of the app with no default: tests and the demo give a temporary one, the real one out of their reach
- Case and slashes → the path resolved to the disk's own case and written with `/`, compared exactly (verified: another spelling is refused by Claude Code); a mark under another spelling is left and the right one added
- Write → Claude Code's own lock folder taken, waited for 5 s at most, never broken; read, one key changed (its entry or `projects` added when absent), temporary file beside it, rename, read back, lock released
- Routes → read a refused folder's step, trust it, open its terminal, list and hide the notices; the last refusals kept in memory, and only a folder just refused can be trusted or opened, never a path the caller names
- Agents → the trust and terminal routes take only a request with an allowed browser `Origin`, and no tool of the catalogue names them (limit: a session with a shell runs as the person and could forge it or edit the file itself; nothing on this machine prevents that)
- Refusal → `409 folder_not_trusted` with the root, from the check before the launch and from `launchFailureOf` on Claude Code's words; the check runs before a recreation archives; a refusal for another reason still undoes the add as today
- Resuming a new folder → the page sends the add again as « Dossier existant », since the folder is now a repository
- Terminal → on Windows a new console window running `CLAUDE_BIN`, the folder given as its working directory, never put in a command line; elsewhere the command to copy; a fake in tests and the demo
- A reply's resume refused for trust → unchanged, it keeps its own failure (out of the request)

### Decided during build
- How does the API know that a place opens the step? → the page sends `X-Trust-Step` with its launch, any refusal without it raising the notice (one forgotten shows a notice too many, never a silence)
- What does « Masquer » hide? → the launches refused there so far, by their name (the bug monitor and the resets are tried again every minute and would bring it back at once); written into FR-48; each branch's « Validé », its merge and each review's corrections have a name of their own
- Does « Masquer » take an agent's request? → no, an `Origin` too, as the trust and the terminal
- Which launches check the trust before their own launch? → a recreation, the bug monitor's reset, « Validé », « Merger sans test », a merged work's corrections (each archives, moves or writes something first)
- How is the repository's root found? → from the files, as the project already does, no git process; a worktree stands for its main checkout only when that one names it back
- A configuration that is a symbolic link → read, never written (the rename would replace the link): the terminal instead
- The home folder → a folder holding it refused too, `409 trust_home_folder`
- A research refused → its own error, `folder-not-trusted`, the folder as its detail, for the page to say in French
- The terminal → `cmd.exe /c start`, since a detached child has no console; `claude` looked for in PATH alone, never in the folder; a network folder gets the command to copy
- The tests' home → a temporary one for the whole suite (`vitest.config.ts`), so that no default path reaches the person's file
- Where does the web hold the step? → one provider in the shell, the refused request kept waiting and sent again by itself on « Faire confiance » or « Réessayer » (one flow for the add, « Nouvelle session » and the agents)
- When does « Réessayer » show? → once the terminal was asked, after a failure, or when it was refused again, the step then saying so
- « Faire confiance » before what the folder declares is read → disabled (nobody trusts what they could not see); a read that fails leaves « Réessayer » and « Annuler »
- « Annuler » in « Nouvelle session » or on an agent's row → the reason in French, over « Lancer » or in the toast (nothing was launched); an agent just switched on stays on
- The Dashboard Projet's own « Nouvelle session » window → opens the step too, being the same window
- « Action suivante » and « Faire un autre retour » → no step, their reason and the header's notice, as the other launches
- The settings' `env` and default permission mode → listed too, a variable by its name alone (a root declaring only those read « Rien de déclaré »; a value may be a secret); written into FR-47
- The notice where the page hides the header → at the page's top, whose height gives way (every page shows it, FR-48); written there
- An automatic merge in a folder not trusted → never holds the next « Tester », as the quota or the CLI mode off; the header's notice says it
- The terminal's window → `NoDefaultCurrentDirectoryInExePath`, since npm's `claude.cmd` calls `node` by its bare name, which cmd.exe looks for in the folder first
- A lock of the configuration that cannot be removed → logged, the trust given (Claude Code takes a stale one back)
- The full screen of a session, and of a panel of Projects → the whole document goes full screen (`usePageFullscreen`), no longer the page alone, whose height gives way to the notice (the notice and the shell's toasts sit outside the page, hidden otherwise); leaving the page leaves it
- A quota yes → holds for the launch sent again after the trust step

## Stages
1. api — `feat(folder-trust): api — Claude Code's trust read before a launch, written only on the person's click`
   - Open: `api/src/features/launches/launches.service.ts`, `api/src/features/projects/projects.add.ts`, `api/src/config.ts`, `api/src/shared/hosts.ts`, `api/src/app.ts`, `api/test/setup.ts`. Follow: `api/src/features/bugs/bugs.opener.ts`.
2. web — `feat(folder-trust): web — « Faire confiance à ce dossier ? » when adding a project and launching`
   - Open: `web/src/features/projects/ui/AddProjectDialog.tsx`, `web/src/features/projects/ui/addProject.ts`, `web/src/features/sessions/ui/NewSessionDialog.tsx`, `web/src/features/sessions/ui/newSession.ts`, `web/src/features/sessions/pages/SessionsLivePage.tsx`, `web/src/features/workbench/ui/workbenchView.ts`. Follow: `web/src/features/app/ui/PendingBuildBanner.tsx`.

## Tests
- api, always on a temporary configuration file: add of a missing folder, an empty one, a non-selo repository → refused, folder and `git init` kept, trusted, added again, setup started; a selo repository → rescanned with no trust asked, its first launch refused then started; a parent's mark, a mark in another case → not trusted; a worktree, a subfolder → covered; trust → that key alone changed, the rest kept; file missing, unreadable, `projects` of another shape, lock held → nothing written, the fallback; a write by another program between two reads and under the lock → both kept; no trust given → nothing launched; `launch_child`, a hand-off and a merge tool → `folder_not_trusted`, notice listed, no trust; the catalogue holds no trust tool; no or foreign `Origin`, a folder never refused → refused; « Workspace not trusted » from the launcher → the code, other failures as today, the add undone; a recreation refused archives nothing; what the root declares, a broken settings file; the terminal's folder never in its command line.
- web: pure helpers alone (error texts by code, the declared list's lines, the resumed add's kind).
- browser (demo, fake launcher, terminal and configuration): add → step → « Annuler », then « Faire confiance » → « Voir la session »; an unreadable configuration → « Ouvrir Claude Code ici », « Réessayer »; « Nouvelle session » and an agent's row; the header's notice, « Voir », « Masquer »; Entrée trusts nothing; 1280 px and 390 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test: two rounds of fixes; open: a Back staying on the same route in full screen (a `/projects` panel, a session) closes the panel but leaves the browser in full screen (minor, likely older than this work); not tested: the native full screen, the real window of « Ouvrir Claude Code ici »
- [x] Spec merged
