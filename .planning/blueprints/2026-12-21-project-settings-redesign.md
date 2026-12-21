# Project settings redesign: one window from Sessions live, its places, its help lines

Pages: `projects`, `sessions-live`, `workbench` · Domain: `project`, `settings` · Components: `api`, `web`

## Spec delta
- sessions-live ~ FR-179 — « …the second a row of quick accesses, « Accès rapides de {projet} », always on its right whatever the width: « Dashboard » (FR-106), then « Serveur », for every project… » → « …the second a row of quick accesses, « Accès rapides de {projet} », across its width: « Réglages » (FR-232) alone on its left, a clear gap, then « Serveur » and « Dashboard » (FR-106) on its right, « Dashboard » last; « Serveur », for every project… »
- sessions-live ~ FR-106 — « « Dashboard Projet », the first button of the quick accesses… » → « « Dashboard Projet », the last button of the quick accesses… »
- sessions-live + FR-232 — « Réglages », the first quick access of a project block's header (FR-179), for every project Selo Ops lists, its gear then « Réglages » (the gear alone when the band lacks room), « Réglages du projet {projet} » on hover and for assistive tech, opens « Réglages du projet » (`projects` FR-31) over the page, the list as it was behind, the address keeping it.
- projects ~ FR-31 — « …opened by a card's gear (FR-30) or the same gear beside the name of the project's view (FR-05), is a window showing, in this order, « Configuration » (FR-32), « Mode » (FR-33), « Réglages selo » (FR-26) and, for a detached project, « Fichiers du compagnon » (FR-34), read each time it opens; only « Réglages selo » writes; » → « …opened by a card's gear (FR-30), the same gear beside the name of the project's view (FR-05) or a Sessions live project block's « Réglages » (`sessions-live` FR-232), is a window 1000 px wide whose header names the project, its base branch and its mode, showing, in this order, « Où c'est stocké » (FR-38), « Revue » and « Déroulé du travail » (FR-26), « Branche et dépôt » (FR-39), « Configuration selo » (FR-32) and, for a detached project, « Fichiers du compagnon » (FR-34), read each time it opens; a list of the sections on its left marks the one in view and scrolls to one on a click (below 640 px, full screen, a row of chips); each section's chip names the place of FR-38 holding it and scrolls to it; every field and fact carries a help line under its label saying what it decides; only « Revue », « Déroulé du travail » and « Branche de base » write; »
- projects ~ FR-26 — « Under the project's facts (FR-05) and in « Réglages du projet » (FR-31), « Réglages selo · {project} » offers « Revue » (« Fonctionnel · Fonctionnel + dev », each with one line of what stops the person, « Personnalisé » shown while « Avancé » sets another value, `settings` BR-34), then « Avancé », folded by default, one row per flow setting (`settings` BR-32), each « Hérité » or one of its values, « Branche cible » a field…La branche de base vient de selo.yaml. », » → « In « Réglages du projet » (FR-31), « Revue » offers two cards, « Fonctionnel » and « Fonctionnel + dev », each with one line of what stops the person (« Personnalisé » shown while « Déroulé du travail » sets another value, `settings` BR-34), then « Déroulé du travail », folded by default, its head counting the settings this project sets (« {n} changés »), its nine flow settings (`settings` BR-32) in three themes, « Questions et réflexion », « Commits et branches », « Relectures et merge », each « Hérité » or one of its values, « Branche cible » (« Où le travail est mergé ; vide, la branche de base. ») a field…tes collègues ont les leurs. », »
- projects ~ FR-32 — « « Configuration » shows the project's manifest (`project` BR-32): its base branch, the selo version…« Ports fixes » when set, » → « « Configuration selo », read-only, shows the project's manifest (`project` BR-32): the selo version…« Ports fixes » when the manifest sets it, Selo Ops' forced value (`server` BR-08) shown beside it, read-only, »
- projects ~ FR-33 — « « Mode » shows » → « In « Branche et dépôt » (FR-39), « Mode » shows »
- projects + FR-38 — « Où c'est stocké », the window's first section, shows one card per place holding the window's settings, each with its letter, name and path, what it holds, who writes it, shared or personal, versioned or not, and its state read at opening: A the manifest (`selo.yaml`, or `.selo/{folder}/selo.yaml` detached, `project` BR-21), its `base_branch` and whether it equals its last commit's; B `.claude/settings.local.json`: « Absent : tout est « Hérité » de C » while absent, else the flow settings it sets by name (« Aucun réglage posé : tout est « Hérité » de C » when none, « Présent » while unread, « Illisible » when it cannot be read) and whether git ignores it, « pas ignoré par git » in amber (`settings` BR-10); C `~/.claude/settings.json`, read only: the count of the values « Hérité » shows and the first three by short name; D the companion `.selo/`, its branch, its file count and its remote (attached: « aucun : projet attaché »); E Selo Ops' data, dashed, not edited here: the project's logo, its agents' models and its forced « Ports fixes », « « Ports fixes » forcés pour ce projet » only while forced; then « Un réglage absent de B prend la valeur de C, sinon celle de selo par défaut. »
- projects + FR-39 — « Branche et dépôt » offers « Branche de base », a choice among the repository's local branches only (`project` BR-15), saved at once with « Branche de base enregistrée : {branche} », « modifié, à commiter » followed by the repository to commit it in (« dans le projet » attached, « dans le compagnon » detached) while the manifest's value differs from its last commit's, a refused or failed read or save said by its reason (a landing session of the project running, the manifest missing, the branches unreadable); then « Mode » (FR-33).
- projects - Non-goal: « Changing a project's manifest, mode or companion from « Réglages du projet »: `/selo-flow:setup` does it. »
- projects + Non-goal: « Changing a project's manifest (its base branch aside, FR-39), mode or companion from « Réglages du projet »: `/selo-flow:setup` does it; the companion's commits not yet pushed. »
- workbench - FR-58 — « « Réglages », in the header beside « Fermer », opens « Réglages du projet » over the Dashboard Projet… »
- workbench ~ FR-59 — « « Nettoyer », in the header beside « Réglages », » → « « Nettoyer », in the header beside « Fermer », »
- workbench - Non-goal: « Writing a landing entry…and writes only the tickets file (`ticket` BR-01) and the base branch's key of `selo.yaml` (FR-58, never committed), never the ideas… »
- workbench + Non-goal: « Writing a landing entry…and writes only the tickets file (`ticket` BR-01), never the ideas… »
- project ~ BR-15 — « Changing it (`workbench` FR-58) » → « Changing it (`projects` FR-39) »
- settings ~ BR-10 — « the project's view says « Ce fichier n'est pas ignoré par git : ajoute .claude/settings.local.json à ton .gitignore » under its selectors » → « « Réglages du projet » (`projects` FR-31) says « Ce fichier n'est pas ignoré par git : ajoute .claude/settings.local.json à ton .gitignore » under « Déroulé du travail » and on its place B (`projects` FR-38) »

## Mockup
[The group header's « Réglages », the window attached, detached, at 360 px, its states, the Dashboard Projet and the project's view before and after](../mockups/2026-12-21-project-settings-dialog.html)

## Business decisions
- Entry from Sessions live → « Réglages » alone on the left of a block's quick accesses, « Serveur » then « Dashboard » on the right; the same window as the cards' gear, which stays (one window wherever the person is)
- « Branche de base » → moves into « Branche et dépôt »; the Dashboard Projet loses « Réglages » and its window, keeps « Revue : … » and « Nettoyer » (an action, not a setting); the project's view loses its « Réglages selo » block, its gear opens the window
- « Où c'est stocké » → five places A–E, E shown never edited, « Ports fixes » forced read-only beside the manifest's; the companion's commits not pushed are not shown (the person pushes, `project` BR-21)
- « Branche cible » and « Branche de base » → both stay, told apart by their help lines; the footnote drops « La branche de base vient de selo.yaml. »
- Texts → every help line and label as the mockup writes them, verbatim

## Technical defaults
- No new route: the settings overview gains Selo Ops' forced fixed ports (E) and the local settings file's existence and git-ignore state (B); A from the base-branch read, C from the project settings read, both existing
- Window on the shared `Modal` with a width of its own (1000 px), full screen below 640 px; the section in view tracked by an intersection observer
- Sessions live opens the projects feature's window through the same `settings={project}` address param; the Dashboard Projet's base-branch window is deleted, its query and save reused by « Branche et dépôt »
- The demo's overview serves a forced « Ports fixes » on its detached project and a set B on an attached one

### Decided during build
- The overview's new parts → `isFixedPortsForced` and `localSettings: {isPresent, isIgnored}` (`isIgnored` null when git cannot say), git asked even while the file is absent (one shape, the web decides what to show)
- Demo's B → read from the demo's real folders (atelier-web's file seeded with two flow settings, excluded through `.git/info/exclude`), not fixed (a flow setting saved in the demo window shows at its next opening); its forced « Ports fixes » stays fixed in the overview only, the servers page's demo settings unchanged (no change to the servers browser tests)
- Tests' repositories → `core.excludesFile` set aside, as the project settings tests do (the machine's global ignore list ignored `.claude/settings.local.json`)
- The window's owner → `ProjectSettingsWindow` (projects' `pages/`), its reads, saves and toast, used by the projects page and, lazy, by Sessions live (one window, one code path); the base-branch hooks stay in workbench's data, imported (across-features), their refusals worded by the projects feature as the mockup does (« une session de merge du projet tourne, réessaie quand elle a fini »)
- The shared `Modal` → a `width` prop (1000 px here) over `size="wide"`; the section in view read from the content's scroll (the last section whose top passed a line 48 px under the top, the line sliding to the bottom over the scroll's last screen, so that every section is marked in turn on a full scroll, the last one at the end; an intersection observer, then a fixed line with an end-of-scroll rule, skipped the sections the end shows), a click marking its section until its scroll stops; a click scrolls the content alone (`scrollIntoView` also scrolled the full-screen box, its header leaving the screen)
- The base branch's save on a detached project → not tried in the browser (the demo's detached project has one branch); its route tests cover it
- Texts the mockup does not draw → B: « Aucun réglage posé : tout est « Hérité » de C », « Présent » while unread, « Illisible », « pas ignoré par git » in amber; C: the first three in `settings` BR-32's order by short names (the mockup skipped « Un seul commit »); D: « aucun distant »; E: « « Ports fixes » forcés pour ce projet » only while forced; the forced value beside the manifest's « Ports fixes »: « Forcés par Selo Ops »; « Dépôt distant » always shown, « aucun » when none; « Déroulé du travail »'s head « · {n} changés » whenever the project sets one, open or folded (the mockup's open state drew it without)
- An unreadable settings file → « Fichier illisible : {path}… Corrige-le pour changer ces réglages. » for each reason, as the mockup words the JSON one
- The quick accesses' labels → hidden below a 330 px band (was 240 px): three labelled buttons and the gap need it
- « Revue »'s cards → `settings.choice.*Desc` capitalised in place (used nowhere else); the Dashboard Projet's `workbench.settings.*` words deleted with its window

## Stages
1. api — `feat(project-settings-redesign): api — the settings overview tells forced fixed ports and the local settings file`
2. web — `feat(project-settings-redesign): web — « Réglages » in Sessions live, the window redesigned with its places and help lines`

## Tests
- api: overview → forced fixed ports on and off; B absent, present and ignored, present and not ignored; demo overview shape
- web: pure `.ts` → the places' state lines (A equal or « à commiter » per repository, B's keys named, C's count), « {n} changés », the sections' order per mode; no component test (`web/CLAUDE.md`)
- browser: a Sessions live block's « Réglages » opens the window (labels at 760 px, icons alone at 360 px); attached and detached windows, nav following the scroll, a chip jumping to its place, « Revue » and a flow setting saved with their toast, « Branche de base » saved and « modifié, à commiter dans le compagnon »; the Dashboard Projet without « Réglages »; the project's view without the block; 1280 px and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
