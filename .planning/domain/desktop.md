# Desktop app

What holds for Selo Ops as a Windows app of its own on the host machine, whatever the page it shows: its terms and its rules.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Build` | `Mode::Build` | The mode where the API serves the built interface. |
| `Dev` | `Mode::Dev` | The mode where the project's dev servers run, the interface rebuilt on each change. |

## Business rules

- **BR-01** — Only the pages of Selo Ops' own local addresses may drive the app's badge, its notifications, its update, its mode, its keeping Windows awake (BR-07) and its folder picker (FR-14), so that no other page can.
- **BR-02** — The app runs only the newest installer of its own checkout's `dist/`, and only when it is newer than itself (`app` BR-01), chosen by the app, never named by the page, so that no page can make it run another program.
- **BR-03** — In « Build », the app serves Selo Ops on a port reserved for it, which no dev slot, demo or test suite of the project ever takes, so that the host's own instance is never mistaken for a worktree's run; the agents it launches call it there, and a dev API of the same checkout, sharing its data, does not start while it runs.
- **BR-04** — Whatever the mode, the app serves Selo Ops on a second port reserved for it, 3901, the built interface in « Build », the project's dev front in « Dev » with the dev API on another, 3902, both outside every dev slot, demo and test suite of the project and distinct from « Build »'s 3900 (BR-03), so that the address the phone reaches through `tailscale serve` never changes with the mode nor collides with a worktree's run, and the phone loads the built interface.
- **BR-05** — The app's window opens no other window: of the links a page opens in a new tab or a new window, only the https address of a claude.ai artifact (on `claude.ai` itself, no other host, port or account in it) and the http or https address of this machine (`localhost`, `127.0.0.1` or `[::1]`, any port, no account in it) leave it, for the default browser (FR-12); every other one stays refused, so that no remote page gets a window of the app.
- **BR-06** — The app's window grants the microphone, without asking, to the pages of Selo Ops' own local addresses alone (BR-01), so that the dictation (`app` FR-19) never waits on a prompt; any other page's microphone, and every other permission (camera included), stays WebView2's own choice.
- **BR-07** — While a session Selo Ops follows is « En cours », or waits for a quota's reset due within 5 hours, or not known yet, to go on (`session` BR-116), the app keeps Windows from going to sleep by itself, the screen still free to turn off, and lets it sleep again within a few minutes once none is; a sleep the person asks for is never prevented, so that work left alone goes on.

## Functional requirements

- **FR-01** — Selo Ops installs on the host machine as a Windows app of its own, « Selo Ops », whose window shows the same pages as the browser and whose icon sits in the notification area while it runs.
- **FR-02** — At start, the app opens Selo Ops in the mode it remembers, « Build » by default: the API serving the built interface on its port (BR-03), the window there; « Dev »: the dev API, the window on the dev front; in both, the phone's front on its port (BR-04), its API the mode's; a server whose address already serves Selo Ops is reused, nothing started, the phone's port then served only if that server serves it.
- **FR-03** — A click on the tray icon shows the window, or hides it when it is in front; the window's close button hides it, and the app and what it started keep running.
- **FR-04** — The tray menu offers « Ouvrir », « Mode » with « Build » and « Dev » (a switch stops what the app started and starts the other mode), « Redémarrer l'API » (restarts what the app started), « Lancer au démarrage de Windows » (a check, on after the first launch) and « Quitter », which stops what the app started, never a server it found running.
- **FR-05** — The tray icon and the taskbar button show the look of `app` FR-24; the taskbar button carries the count of sessions « à traiter » (`session` BR-04) as a badge over it, and the tray icon the tooltip « {n} sessions à traiter »; at zero, neither, so that the sessions' state reads without opening the window.
- **FR-06** — While the window is hidden or not in front, a session that enters a state its project's choice checks, or a pinned session with « Me notifier » on (`app` FR-05, FR-07, FR-36), raises a Windows notification naming its state and its project, with its title (`session` BR-75); a click shows the window on the session's detail; the window's page never asks the browser's permission nor registers as a device of `app` FR-16, its notifications being these alone, whatever the page.
- **FR-07** — A second launch of the app, without a command (FR-09), brings its window to the front instead of starting another; a `selo://{path}` link opens `{path}` of Selo Ops in the window.
- **FR-08** — A start that fails (Node missing, the build or the dependencies missing, a port held by another program, its data held by another API of the checkout) shows its reason in the window with « Réessayer », nothing left running.
- **FR-09** — The app's exe takes a command, for a script or an agent to drive it: `--restart` does what « Redémarrer l'API » does, `--mode build` or `--mode dev` what the menu's « Mode » does (FR-04, FR-11); the running app does it without coming to the front; a first launch with `--mode` starts in that mode; any other argument counts as no command.
- **FR-10** — In the app's window, « Mettre à jour » (`app` FR-28) launches the installer of `dist/` when it is newer than the app (BR-02), then the app quits, stopping what it started, so that the installer can replace it; a launch that fails shows « Impossible de lancer l'installeur : {raison} » in the panel, the app kept running; when only the interface or the API built is newer, it restarts the API as « Redémarrer l'API » does (FR-04) and reloads once the API answers again, a minute at most, as `app` FR-29 waits for it.
- **FR-11** — In the app's window alone, « Réglages » (`app` FR-08) opens on the section « App de bureau »: « Mode » « Build · Dev », the current mode selected; a click on the other switches at once, as the tray menu's « Mode » does (FR-04), no « Enregistrer » needed; the mode stays the app's own setting, never in Claude Code's settings file (`settings` BR-01).
- **FR-12** — In the app's window, a click on a claude.ai artifact's link (sessions-live FR-146) opens the artifact in the system's default browser, where the person is already signed in to claude.ai, and a click on a link to an address of this machine (an app's « Ouvrir dans le navigateur », `apps` FR-03, a server's or a service's URL, `servers` FR-03, FR-10, and Selo Ops' own pages opened in a new tab, such as the help or an attachment) opens it there too; never in a window of the app (BR-05).
- **FR-13** — In the app's window, a dictation whose microphone cannot open (`app` FR-20) while Windows blocks the microphone (for the device, for the user or for desktop apps) says under the field « Windows bloque le micro pour les applications de bureau : ouvre Paramètres › Confidentialité et sécurité › Microphone. » instead of `app` FR-20's microphone message; any other failure, and any browser, keeps `app` FR-20's message.
- **FR-14** — In the app's window, « Parcourir… » (`projects` FR-44) opens Windows' own folder picker over the window, at the folder given when it exists; the folder chosen fills the field, a cancel changes nothing, and a second click while it is open opens no other.

## Non-goals

- Installers built anywhere but on the host (CI, packages, a download page): the host builds its own.
- A state icon in the Start menu, on a shortcut or in the installer: they keep the icon at rest.

Retired:
