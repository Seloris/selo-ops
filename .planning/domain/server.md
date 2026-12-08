# Server

What holds for a project's dev servers and services on this machine, whatever the page: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `serveur` | `Server` | A component of a checkout's selo.yaml, run on that checkout. |
| `service` | `Service` | A service of a project's selo.yaml, one for every checkout of the project. |
| `lanceur` | `startedBy` | Who started a server: « Selo Ops », a session or « Terminal ». |
| `Garder lancé` | `keepAlive` | A server started again by Selo Ops when it crashes. |
| `Relancer sur changement` | `restartOnChange` | A server that does not reload by itself, restarted once its code changed. |
| `Lancé ailleurs` | `foreign` | A server answering on its port with no run record, started outside selo. |
| `Ports fixes` | `fixedPorts` | A project whose servers run on slot 0 only, one checkout at a time. |

## Business rules

- **BR-01** — A server is a component of the selo.yaml of a project's checkout, run on that checkout (the base first, then its worktrees whose checkout is still on disk, its folder holding its `.git`, or that a live run still holds, `project` BR-05), or a service of that selo.yaml, one for every checkout of the project; its state is « En marche » (it answers on its URL), « Démarrage… » (started, not answering yet), « Arrêté » or « Planté » (ended with no stop asked, with its exit code and its last log line), and its launcher « Selo Ops », a session or « Terminal », as the selo plugin records it.
- **BR-02** — Selo Ops starts a server only with the command the selo.yaml of a checkout it already knows gives, by the selo plugin's own run rules (slot, ports shifted by 10 per slot, the peers' URLs, the `needs` order, services first, the plugin's run records and logs, launcher « Selo Ops »), never a command, a path or a port from the request, and only on the person's click or a « Garder lancé » they set (BR-06), so that no page can make it run anything else.
- **BR-03** — A server Selo Ops started keeps running, with no window, when Selo Ops stops, restarts or updates (the desktop app's restart included), and is found again with its state, log and settings once Selo Ops is back.
- **BR-04** — A server a session started through selo reads like one Selo Ops started (log, exit code, start time) and takes the same actions; stopping it while its session is open asks a confirmation naming the session, so that a session still using it is not broken unwarned.
- **BR-05** — A server « Lancé ailleurs » is a port of a checkout's manifest that answers with no live run record, whose listening process runs from inside that checkout (its program's path or its command line): only its port, process and pid are known, no log; Selo Ops takes it over only on the person's confirmation naming the process, pid, folder and port (stopped, its port awaited free, started again through Selo Ops), and never offers it when it cannot be sure which checkout the process belongs to.
- **BR-06** — « Garder lancé », off by default, per component and checkout (per project for a service): a server that crashes is started again after 2, 5, 15, 30 then 60 s, given up after 5 failures within 10 minutes; a server Selo Ops itself started that a reboot ended is started again when Selo Ops starts; a stop asked by the person or by a session always wins; a session's server that crashes is started again by Selo Ops, which becomes its launcher; a removed worktree's settings go with it.
- **BR-07** — A component reloads by itself when its manifest says `reloads: true`, else when its command watches (watch, vite, `nx serve`), a guess the person can change in Selo Ops; one that does not is « Code modifié depuis le démarrage » once a file git tracks under its path (bin, obj, node_modules and dist left out) changed since it started, and with « Relancer sur changement » on (off by default) it restarts after 3 s with no new change.
- **BR-08** — A project with fixed ports (`fixed_ports: true` in its selo.yaml, or forced in Selo Ops' project settings) runs on slot 0 only, one checkout at a time: the checkout holding them « tient les ports », and no other checkout of the project starts until they are freed there.
- **BR-09** — A service « vu seulement », declared in Selo Ops' project settings (a name with a port, a Windows service name or a process name), is shown, never started nor stopped, and a Windows service is never touched; a known dev service found running on the machine and not declared is suggested in the project's settings, never added alone.
- **BR-10** — Selo Ops' own reserved ports (`desktop` BR-03, BR-04) and the desktop app's processes show locked, and a demo run shows « démo », read only: neither is ever stopped nor started again from Selo Ops.
- **BR-11** — A server's log stays on this machine, its latest output only (2 MB, and the file before it), never sent elsewhere; the server settings (BR-06 to BR-09) are Selo Ops' own, kept in its own data, never in a repository nor in Claude Code's settings file (`settings` BR-01).

Retired:
