# App launcher

Pages: `apps` (new, `Route: /apps`) · Domain: `app` · Components: `api`, `web`

## Spec delta
- apps + FR-01 — An app is a front component with a « serve » command of the selo.yaml of a project's base checkout (`project` BR-01, `server` BR-01), never of a worktree; under « Apps » and « Tes apps, lancées sur leur checkout principal », the apps the person chose to show (FR-05) are cards in a grid, by name, one per line below 640 px, read again every 5 s.
- apps + FR-02 — A card reads its project's logo, the app's name (« {projet} · {composant} » until the person names it, FR-05), its description when set, its state « En marche », « Démarrage… », « Arrêté » or « Planté » (`server` BR-01), its URL and « depuis {durée} » while it runs, « Dernière ligne {ligne} » when it crashed, and « Voir dans Serveurs », which opens the servers page.
- apps + FR-03 — A stopped or crashed app offers « Démarrer », which starts it and the components it needs on the base checkout, launcher « Selo Ops » (`server` BR-02); a running one offers « Ouvrir », its URL in a new tab, and « Arrêter », which stops it and the components it needs that no other running component of that checkout needs, asking first as `servers` FR-06 does when one of them belongs to an open session (`server` BR-04); an action under way disables the card's buttons until it ends.
- apps + FR-04 — While a worktree holds its project's fixed ports, a stopped app reads the line `servers` FR-08 gives (« Ports fixes : un seul checkout à la fois… ») and offers no « Démarrer » (`server` BR-08); a start refused or failed reads its reason under the card as `servers` FR-09 words it (a port held by another program, refused only with fixed ports; any other failure its reason), nothing started; a locked app, its demo running or « Lancé ailleurs » (`server` BR-10, BR-05), offers « Ouvrir » alone, and nothing without a URL known.
- apps + FR-05 — « Gérer les apps » opens a side panel (full screen below 900 px) listing every app of every project, grouped by project, each with « Afficher », off by default, so that only the apps the person picks show, its name and a one-line description, editable; each change is kept at once in Selo Ops' own data, never in a repository (`server` BR-11).
- apps + FR-06 — With no app shown, « Aucune app affichée » and « Choisis celles à afficher dans « Gérer les apps ». »; with no app at all, « Aucune app à lancer » and « Une app apparaît ici dès que son projet a un selo.yaml avec un front et sa commande « serve ». », pointing to `/selo-flow:setup`; a failed read, « Impossible de lire les apps : {erreur} » with « Réessayer ».
- apps + Non-goal: « Running an app on a worktree, its journal, « Garder lancé »: the servers page does it (`servers` FR-02). »
- app ~ FR-38 — « The space switch « Code · LifeOS » highlights the current space: « Selo Code » the pages of the tabs and the help, « Selo LifeOS » the pages under `/life`; a click opens the last page of that space seen in this browser (« Live », « Aujourd'hui » at first); in LifeOS the wordmark reads « SELO LIFEOS », « LIFEOS » in the LifeOS colour, and the tabs give way to its side column (FR-39); « Code » carries in amber the count of sessions « à traiter » (`session` BR-04) while LifeOS is shown… » → « The space switch « Apps · Code · LifeOS » highlights the current space: « Selo Apps » the page `/apps` (`apps` FR-01), « Selo Code » the pages of the tabs and the help, « Selo LifeOS » the pages under `/life`; a click opens the last page of that space seen in this browser (« Apps », « Live », « Aujourd'hui » at first); in Apps the wordmark reads « SELO APPS » and no tabs show; in LifeOS the wordmark reads « SELO LIFEOS », « LIFEOS » in the LifeOS colour, and the tabs give way to its side column (FR-39); « Code » carries in amber the count of sessions « à traiter » (`session` BR-04) while Apps or LifeOS is shown, « LifeOS » the count of to-dos late or due today (`life` BR-02), neutral, none at 0. »

## Business decisions
- Where the launcher lives → a third space « Apps », first in the switch « Apps · Code · LifeOS », one page `apps` at `/apps`, no tabs (the request: before Code and LifeOS; one page needs no tabs)
- What an app is → a front with a « serve » command of a selo project's base checkout, started with what it needs by the Serveurs machinery; never a worktree, never a command outside its selo.yaml (the request; `server` BR-02)
- Which apps show → none by default; « Gérer les apps » picks them, names them and describes them (the request: the person picks)
- « Arrêter » → stops the app and what it needs, except what another running component of the checkout still needs; a session's server asks first (one click, never breaking another app nor a session unwarned)
- Journal, « Garder lancé », worktrees → left to the servers page, reached by « Voir dans Serveurs » (acting on details stays in one place)

## Technical defaults
- Start and stop → the servers service's own `start` and `stop` on the base checkout (its checks, run.mjs, records, confirmation), never new run logic; the API computes the stop set from the manifest's `needs`
- Manifest → the servers' manifest reader extended with each component's `kind` and `needs`, read from the plugin's own reader
- API → `GET /v1/apps` (every app with its project, URL, state and settings, from the servers' read of base checkouts), `POST /v1/apps/{project}/{component}/start|stop` (`isConfirmed` as the servers' stop), `PUT /v1/apps/{project}/{component}/settings` (shown, name, description); writes behind `hostGuard`
- Storage → one `app_settings` row `apps`, keyed by project id and component name; an app gone from its manifest drops at read, its settings with it
- Name and description → trimmed, 60 and 140 characters at most, empty means the default
- « Ouvrir » → a plain link, new tab, `rel=noopener` (the desktop app opens it as its other links)
- Logo → Sessions live's saved logo by the project's name, else the name's default, as the servers page
- Space → `space.ts` gains `apps`, first page `/apps`, the last page kept as the other spaces
- Demo → the demo's servers' fronts as apps, two of them shown, a fake runner as Serveurs'

### Decided during build
- Which app is locked → a demo run or a server « Lancé ailleurs » (`isLocked`): its take-over stays on the servers page (`server` BR-10, BR-05)
- What a start names → the app plus the needs, transitively, that do not run yet, so the servers' port checks cover them too (run.mjs starts them anyway)
- How the front knows a stop asks → each app carries `stopSession`, the open session's server its stop set holds; the API still refuses with `session_server` until `isConfirmed` (`server` BR-04)
- A gone app's settings → dropped only for a project whose manifest was read; a failed read keeps them (a passing error loses nothing)
- A port held on a project without fixed ports → no refusal: run.mjs takes the next free slot, as on the servers page; `port_held` comes with fixed ports only
- When a name or a description is kept → on leaving its field, trimmed, only when it changed; the fields hold 60 and 140 characters at most (no save per keystroke)
- A card's words → the servers page's own (states, « depuis », « Dernière ligne », refusals, the stop's confirmation) and its state pill, reused from the servers feature, so both pages read alike
- « Ouvrir » with no URL known → not offered (a locked app without a URL offers nothing)
- A worktree holding the fixed ports → the card reads the servers' « Ports fixes » line in place of « Démarrer »; each app carries `heldBy` (review)
- A start refused because a worktree took the fixed ports after the last read → the `fixed_ports_held` problem carries `heldBy` (branch, components), worded as the card's line (browser test)
- One read per request → the servers service hands its base checkouts with their manifests (`bases`, `base`) and takes that read back on start and stop; the apps read no manifest of their own (review)
- A project gone from the project list → its apps' settings dropped at the next read (review)
- A name or a description whose save fails → the field gives the stored value back; a field not being edited follows the stored value (review)
- « Ouvrir » → `ButtonLink`, the shared button's look on a link, added to `shared/ui` (review)
- The stop's confirmation → titled with the app and the open session's component, the session's title as the servers' confirmation words it

## Stages
1. api — `feat(app-launcher): api — apps of the base checkouts, their settings, start and stop through the servers service`
2. web — `feat(app-launcher): web — « Apps » space, launcher cards and « Gérer les apps » panel`

## Tests
- api: candidates (a front with « serve » only, base checkout only, worktrees ignored, a project without selo.yaml absent), hidden by default, settings saved, trimmed and capped, an unknown app 404, start on the base checkout, the stop set (a need another running component uses kept), a session's server unconfirmed 409, locked and demo refused, fixed ports held, `hostGuard`, a gone app's settings dropped, the demo seed; never a real server
- web: the pure helpers (default name, sort, card actions by state, the space of `/apps` and its first page) in `*.test.ts`
- browser: on the demo at 1280 and 360 px, the switch across the three spaces, « Gérer les apps » showing and naming an app, « Démarrer » then « Ouvrir » and « Arrêter » with a session's confirmation, a refused start's reason, the empty and failed states

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test (open: after a refused start, the « Ports fixes » line shows twice once the list reads `heldBy`, the refusal kept beside the card's own line; in technical-debt.md)
- [x] Spec merged
