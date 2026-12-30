# Push button: a project's base branch pushed in one click

Pages: `workbench` · Domain: `project` · Components: `api`, `web`

**Safety, for every stage, review and test:** no agent ever runs `git push` in its shell, a fixture included. A push runs only through the API's code under test, on temporary repositories whose remote is a local bare one. The demo and the browser test never reach a real repository of the person.

## Spec delta
- workbench + FR-86 — « Push », in the header beside « Nettoyer » (FR-59), shows the count of commits to push, « Push ({n}) », as the project's git has it (`project` BR-80), the remote not asked, read again while the Dashboard Projet is open; it is disabled with its reason on hover when there is nothing to push (« Rien à pousser »), no remote repository (« Aucun dépôt distant »), no such local branch, a tracked branch of another name (named), git failing, or a Selo Ops that does not push (`project` BR-81); while a push of the project runs, whichever window started it, it reads « Push en cours… », disabled.
- workbench + FR-87 — A click on « Push » asks the remote where its branch stands, then shows in « Pousser {branche} » the branch, the remote's name and its address without credentials, and the commits to push, newest first, each with its short sha and subject (the newest 200, then « et {n} autres »), « La branche sera créée sur le dépôt distant » when it is not there yet; « Pousser » is the one confirmation, « Annuler » or Échap pushes nothing; when the branch, the remote or what it holds changed since, nothing is pushed: the window shows the new list with « La branche a changé depuis : relis la liste avant de pousser. » and waits for another click.
- workbench + FR-88 — A push done closes FR-87's window with the toast « {n} commit(s) poussé(s) vers {distant}/{branche} » and brings « Push », and the project's « commits non poussés » (`projects` FR-02, FR-05), up to date; one refused or failed keeps the window open with its reason (`project` BR-82), and under it the remote's or the hook's own last lines, credentials removed, when they say more.
- project + BR-80 — Selo Ops pushes a project's base branch alone (BR-15), from its code repository, to the branch of the same name on its remote: the one the branch tracks, else `origin`; a branch that tracks another name is not pushed; what goes is the commit the person confirmed, at the address and onto the remote commit they were shown, anything else asking again; never a forced push, a tag, another branch, a worktree's branch, a submodule nor a detached project's companion (BR-21), and the checkout, the local branches and git's configuration stay as they are.
- project + BR-81 — A push starts only on the person's click on « Pousser » (`workbench` FR-87), in a request that comes from Selo Ops' page; no launch, no timer, no landing and no tool given to an agent (`session` BR-76) ever pushes, and the agents' own rule never to push is unchanged; only the Selo Ops of its base checkout pushes, never a dev run in a worktree of Selo Ops, and the demo pushes to its own temporary repositories alone.
- project + BR-82 — A push is refused, nothing forced, pulled nor merged, when the remote has commits the branch lacks, the credentials are missing or refused, the remote cannot be reached, it protects the branch or refuses the commits, the project's own pre-push hook refuses, a landing session of the project runs or starts (`session` BR-49), or another push of the project runs, each said for itself; git never asks for anything (no prompt, no credential window), and what does not answer in time is stopped with all it started, the person told the push may have gone through, as when the remote never confirms it.

## Business decisions
- The base branch tracks a branch of another name (`develop` tracking `origin/main`)? → not pushed, the button says why (« vers la même branche »: pushing to either name could surprise)
- Can a dev run of Selo Ops in a worktree push? → no, only the base checkout's Selo Ops, the desktop app included (an agent testing a later work on real data could otherwise click « Pousser »)
- The project's own pre-push hook? → it runs as for a push by hand, its refusal shown, never bypassed
- A session at work or a branch under test in the project? → does not block, the base branch alone goes at the confirmed commit; a merge under way does
- The remote moved ahead? → said, with « Récupère-les d'abord dans le dépôt »; Selo Ops offers no pull

### Decided during build
- The remote lacks the branch, but its other branches already hold every commit? → « Rien à pousser », the branch not created (FR-86 disables the button when there is nothing to push)

## Technical defaults
- The export's `unpushedCount`? → not the button's source: it counts the checkout's HEAD against its upstream, wrong under test and null without one; the button reads the base branch against the remote's last known commits, in git, on opening, every 30 s, on focus and after a push; never on the 5 s poll
- Routes → `GET /v1/projects/{id}/push` (state, no network), `GET /v1/projects/{id}/push/preview` (asks the remote), `POST /v1/projects/{id}/push` behind `requireOrigin` with the branch, the commit, the remote, its shown address and its commit (null when new), all compared with a fresh read, never used as given; the POST answers once the push ended
- What the remote holds → `ls-remote` on the push address, no fetch, no ref written; a remote commit unknown here or not an ancestor is « ahead »; a branch new there lists the commits none of the remote's branches known here holds
- The push → explicit `{full sha}:refs/heads/{branch}` to the named remote, no `+`, no force option, tags and submodules off whatever git's configuration says; the race left between the last read and the push is git's own non-fast-forward refusal (limit: a remote rewound in that instant would get more commits than shown)
- No prompt → stdin closed, `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never`, `credential.interactive=false`, askpass programs emptied, ssh in batch mode added to the person's own ssh command, never replacing it
- Time limits → 30 s to ask the remote, 4 minutes to push (a hook, large files), then the whole process tree ended, Windows included
- Refusal codes → `409` `push_changed`, `remote_ahead`, `push_running`, `landing_running`, `push_unavailable`, `no_remote`, `branch_missing`, `upstream_other_name`, `nothing_to_push`; `502` `credentials_refused`, `remote_unreachable`, `branch_protected`, `push_rejected`, `hook_refused`, `git_failed`; `504` `push_timeout`; read from git's porcelain output and its messages in the C locale by one pure function, an unknown message being `git_failed`
- Address → the user info of an http(s) one and any password or query removed, in every answer, error and log; several push addresses on one remote → `git_failed`, said in the detail
- One push at a time → per repository, in memory, held from the POST's first check to its end, whether or not the page stays open
- Reach → a required option of the app with no default: the server's pushes from Selo Ops' base checkout alone; tests and demo pass « local only », git itself then refusing any transport but `file` (`GIT_ALLOW_PROTOCOL`)
- The project's counts elsewhere → its export file rescanned after a push, a failed rescan logged, never failing the push
- Demo → bare remotes in the demo's own folder, made by cloning, never by a push: one project with 3 commits to push, one whose remote is ahead, one whose remote's hook refuses as a protected branch, one with nothing to push; the others have no remote

### Decided during build
- The remote silent for 30 s when asked? → `502` `remote_unreachable`, `push_timeout` staying the push's alone (nothing was sent, so « may have gone through » would be wrong)
- The last lines of the remote or of the hook → `pushOutput`, a list of the problem details, 12 lines at most, absent when nothing more was said
- A replayed push, the remote already at the commit → `nothing_to_push`; `push_changed` only when a new list can be shown
- Signed pushes (`push.gpgSign`) → off for this push (limit: a server that requires them refuses; signing could open a window)
- An ssh host whose key is unknown → `remote_unreachable`, git's line shown (nothing accepts a key for the person)
- Prompts checked on this machine, against a local server only → Git Credential Manager and ssh refuse at once, no window; limit: Git Credential Manager itself notes a new host's provider in the person's global git configuration, as on a push by hand
- Demo → ledger-api 3 to push, harbor-mobile ahead, selo-ops protected, atelier-web nothing; its scanner updates the pushed project's « commits non poussés »
- « Pousser {branche} » while the push runs → stays open, « Annuler » and Échap held until the answer (they could no longer push nothing; limit: up to 4 minutes and a half)
- The list shown → read once per opening, never by itself (focus, reconnection), so that a click confirms what was read
- No answer to the push at all (Selo Ops stopped meanwhile) → « le push est peut-être passé, vérifie le dépôt distant », as for a timeout
- « Push » disabled → `aria-disabled`, still focusable, so that its reason is read by keyboard
- A push started in another window → « Push en cours… » within 30 s, the button's own refresh; a click meanwhile is refused with `push_running`
- The header below 640 px → the title on its own line, the three buttons under it (`Modal`'s `isTitleWrapped`)
- The remote reports nothing once the commits went (a connection cut) → `502` `push_unconfirmed`, « il est peut-être passé, vérifie le dépôt distant », git's own lines under it; neither `git_failed` nor `remote_unreachable`, which say nothing went
- The link breaks during the push with no ref reported → `push_unconfirmed` too, before the hook's refusal when git's own push lines say so; `remote_unreachable` only when git never reached the remote or nothing was sent (limit: a pre-push hook that pushes elsewhere itself and is cut reads as unconfirmed)
- A user name of 16 characters or more in a remote's address → taken for a token and removed from git's lines, a password after it or not (limit: a long ordinary name is hidden too)
- Échap while a confirmed action runs, in every `ConfirmDialog` → stopped at the key; a dialog the browser closes all the same (a phone's back gesture) is opened again at once
- The confirmation button while its action runs, in every `ConfirmDialog` → `aria-disabled`, so that the focus stays on it; the focus lost with a button that goes (a new list read) comes to the dialog

## Stages
1. api — `feat(push-button): api — push a project's base branch at the confirmed commit`
   - Open: `api/src/features/projects/projects.basebranch.ts`, `api/src/features/projects/projects.routes.ts`, `api/src/shared/hosts.ts`, `api/src/shared/claude.ts`, `api/src/app.ts`, `api/src/seed/demo.ts`. Follow: `api/src/features/projects/projects.cleanup.ts`.
2. web — `feat(push-button): web — « Push » and its confirmation in the Dashboard Projet`
   - Open: `web/src/features/workbench/pages/WorkbenchModal.tsx`, `web/src/features/workbench/data/useWorkbench.ts`, `web/src/features/workbench/ui/workbenchView.ts`, `web/src/shared/lib/i18n/fr.json`. Follow: `web/src/features/workbench/ui/CleanupDialog.tsx`, `web/src/features/workbench/ui/cleanup.ts`.

## Tests
- api, temporary repositories with a local bare remote, the push run by the service: state (count, none, no remote, no branch, upstream of another name, checkout on another branch, a landed worktree's branch ignored); preview (list, 200 cap, new branch, empty remote, stale tracking ref); push (exactly the confirmed commit, a commit made after it stays; tags with `push.followTags` on, other branches and a detached project's companion stay; checkout and configuration unchanged); refused with the remote unchanged: branch, address or remote moved since, remote ahead, second push at once and a replayed one, landing running or starting, hook on either side, protected branch, remote folder gone, timeout with its process tree ended, a worktree's Selo Ops, no `Origin` or a foreign one, a missing field; a non-`file` address refused in « local only »
- api, pure: git's messages (GitHub, GitLab, Azure DevOps, ssh, network) to their codes, addresses without credentials, the environment that never prompts; the agents' tool list holds no push
- web: `*.test.ts` of the label, the reasons, each code's French text and the toast
- browser, demo only: « Push (3) » → list → « Pousser » → toast, then « Rien à pousser » on hover; « Annuler »; remote ahead; protected branch; no remote; 1280, 640 and 360 px, both themes

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
