# Serveurs

Route: `/servers` · Domain: `server`, `project`, `session`, `app`

The dev servers and services of the person's projects on this machine, so that they see what runs, what crashed and who started it, and start, stop or keep running each one from one place.

## Header

- **FR-01** — Under « Serveurs » and « Les serveurs de dev de tes projets, sur cette machine », a summary line counts « en marche », « en démarrage », « plantés », « par un terminal », « par des sessions », « gardés lancés » and « services » of the projects shown (FR-16), a zero left out; while servers « Lancé ailleurs » of the projects shown exist (`server` BR-05), a banner names their projects and components, « Reprends-les pour avoir leur journal et « Garder lancé ». »; read again every 5 s. The « Serveurs » tab's count of crashed servers (`app` FR-03) stays over every project.
- **FR-16** — « Projets », at the end of the title's line, opens Sessions live's « Projets affichés » checklist (`sessions-live` FR-05), its selection the same, kept in the same place of this browser, so that a project unchecked in either page is hidden in both and « Tous » shows them all: the projects in the order set in Sessions live, each with its count of servers « en marche », « Tous » with their sum, a pill on the button counting the projects unchecked; a project is matched to Sessions live's by its name, and one Sessions live does not list (no session of its in the export) is checked or unchecked here alone, until it is listed there. Only the projects checked show, their blocks in that order; until Sessions live's projects are read, every project shows and « Projets » waits; with none checked, « Aucun projet coché : coche au moins un projet dans « Projets ». ».

## Projects and checkouts

- **FR-02** — One block per project (`project` BR-01): its logo, its name, its counts and « {n} checkouts » (« rien en marche » when nothing counts), « Ports fixes · un checkout à la fois » for fixed ports (`server` BR-08) and « Réglages » (FR-12); in it one table, a column per component of its checkouts, one compact row per checkout (FR-18 orders them): its branch (its folder on hover), « checkout principal » on the base, its slot when known, « tient les ports » on the holder, then per component its state's dot and its port, followed by « Terminal », « démo », its running time, « Démarrage… » or « planté » when it has one, « — » for a component the checkout lacks, then « Tout démarrer », « Tout relancer » and « Tout arrêter » as icons, and its chevron (FR-19); below 640 px each row is a line, its branch and actions, then its components' dots and names. A checkout's open rows start with « checkout principal » or « worktree {nom} » and its folder, and « Tout reprendre dans Selo Ops » while it has servers « Lancé ailleurs ».
- **FR-18** — In a project, the base checkout's row comes first, even idle; then each worktree that runs, starts or crashed (or gave up « Garder lancé »), its rows open; then one row « {n} checkouts sans serveur » naming the idle worktrees, folded by default, which unfolds one compact row per idle worktree; a worktree that starts while the page is open stays with the active ones until the page is reloaded, so that no row jumps into the fold under the person's eyes; each project's idle fold is remembered in this browser.
- **FR-19** — A checkout row's chevron, « Déplier {branche} » or « Replier {branche} », opens its full rows (FR-03 to FR-09) below it, and folds them; an active checkout's rows are open by default, an idle one's folded, and each checkout's choice is remembered in this browser.
- **FR-17** — A chevron before a project's logo, « Replier {projet} » or « Déplier {projet} », folds its block to its header (logo, name, counts, « Réglages »), and unfolds it; each project's fold is remembered in this browser, apart from Sessions live's.
- **FR-03** — One row per component of the checkout (`server` BR-01), a card below 640 px: its state (« Planté · code {n} »), its name, its URL as a link showing its port, « depuis {durée} » while it runs or « à {heure} » once ended, and its launcher, « par Selo Ops », « par Session · {titre} » linking to the session while it is neither archived nor gone, ended or not (then plain text with « (terminée) ») or « par Terminal »; a crashed one adds « Dernière ligne {ligne} » and « Voir le journal ».
- **FR-04** — A row offers « Démarrer » when stopped or crashed, « Relancer » and « Arrêter » while it runs, « Journal » (FR-11), the switch « Garder lancé » (`server` BR-06) and, for a component that does not reload itself, « Relancer sur changement », else « Se recompile seul » (`server` BR-07); an action under way disables the row's buttons until it ends.
- **FR-05** — A component modified since it started reads « Code modifié depuis le démarrage », « {n} fichiers de {dossier}/ changés il y a {âge} » and « Relancer » (`server` BR-07); one whose service is stopped reads, muted, « {service} est arrêté : {composant} en a besoin (voir Services du projet). », with no start button there.
- **FR-06** — « Arrêter », on a row or a checkout, of a server of an open session asks « Arrêter {composant} de {projet} ? » naming the session, « elle peut encore s'en servir », confirmed by « Arrêter » (`server` BR-04); a server Selo Ops started, or one of an ended session, stops without a question.
- **FR-07** — A row « Lancé ailleurs » (`server` BR-05) reads « par Terminal », « Processus {programme} pid {pid} · {dossier} » and « Reprendre dans Selo Ops », which asks « Arrêter {composant} de {projet} ? » with the process, pid, folder and port, confirmed by « Arrêter et reprendre »; « Tout reprendre dans Selo Ops » asks once, listing every process.
- **FR-08** — A « Garder lancé » given up reads « Garder lancé : abandonné après 5 échecs en {durée} · {dernière ligne} » with « Réessayer » and « Journal »; a checkout of a fixed-ports project that does not hold them reads « Ports fixes : un seul checkout à la fois. Les ports sont tenus par {branche} ({composants}). Arrête-les là, puis démarre ici. », with no start (`server` BR-08); one kept from starting by a browser test's turn (`server` BR-12) reads « L'instance est à {session} pour son test navigateur. », with no start; a locked server (`server` BR-10) reads « par l'app de bureau » or « démo », with no action.
- **FR-09** — A start refused because its port is held reads under its row « Port {port} pris par un autre programme {programme} · pid {pid} : libère-le, puis réessaie. », any other failure its reason, nothing started.
- **FR-15** — « Relancer », on a row, a checkout, a « Code modifié depuis le démarrage » line or the journal, of a server of an open session asks « Relancer {composant} de {projet} ? » naming the session, « elle peut encore s'en servir », confirmed by « Relancer » (`server` BR-04: a restart stops it first).

## Services

- **FR-10** — « Services du projet », « un seul pour tous les checkouts », lists one row per service (`server` BR-01): state, name, URL, since when, launcher, « Utilisé par : {composants} », and for one of the selo.yaml « Journal », « Démarrer » or « Relancer » and « Arrêter », and « Garder lancé »; a service « vu seulement » (`server` BR-09) reads « Vu seulement : ni lancé ni arrêté d'ici », with no action.
- **FR-14** — A service of the selo.yaml that answers with no run record (started outside selo) reads « En marche » and « Lancé hors de selo : jamais arrêté d'ici », with no « Démarrer », « Relancer » nor « Arrêter » (`server` BR-02).

## Journal

- **FR-11** — « Journal » opens a side panel (full screen below 900 px): « Journal · {composant} », its state, project · branch · slot, its command, folder and port, then its latest 500 lines, read only, no input, Selo Ops' own lines (start, stop, exit code) in green; « Suivre » keeps the bottom in view while it runs, scrolling up leaves it, « Aller en bas » takes it back; « Copier »; the row's start or restart; « Gardé sur cette machine seulement, 2 Mo par composant au plus. »; Échap or the cross closes it.

## Project settings

- **FR-12** — A project's « Réglages » opens a side panel (full screen below 900 px): « Ports fixes » forced or not (`server` BR-08), per component « Se recompile seul » (`server` BR-07), the services « vus seulement » added (a name with a port, a Windows service name or a process name) or removed, and the services suggested with « Ajouter » (`server` BR-09), each change kept at once.

## Empty and errors

- **FR-13** — With no project holding a selo.yaml, « Aucun serveur à gérer » and « Les projets apparaissent ici dès qu'ils ont un selo.yaml avec des commandes « serve ». »; the projects with nothing to run (no selo.yaml, or no server, service, reserved port nor unreadable selo.yaml in any checkout) share one line « Rien à lancer » at the bottom of the page, each named with « {n} checkouts, aucun composant « serve » » or « pas de selo.yaml, voir /selo-flow:setup », whose chevron unfolds their blocks, a project without selo.yaml reading « pas de selo.yaml » and « Selo Ops ne sait pas quoi lancer ici », pointing to `/selo-flow:setup`; a failed read, « Impossible de lire les serveurs : {erreur} » with « Réessayer ».

## Non-goals

- A terminal: no input to a server, no command but the manifest's (`server` BR-02).

Retired:
