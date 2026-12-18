# Apps

Route: `/apps` · Domain: `server`, `project`, `app`

The person's own apps, each started on its project's base checkout from one card, so that they launch, open and stop the apps they use without going through the servers page.

## Header and grid

- **FR-01** — An app is a front component with a « serve » command of the selo.yaml of a project's base checkout (`project` BR-01, `server` BR-01), never of a worktree; under « Apps » and « Tes apps, lancées sur leur checkout principal », the apps the person chose to show (FR-05) are cards in a grid, by name, one per line below 640 px, read again every 5 s.
- **FR-06** — With no app shown, « Aucune app affichée » and « Choisis celles à afficher dans « Gérer les apps ». »; with no app at all, « Aucune app à lancer » and « Une app apparaît ici dès que son projet a un selo.yaml avec un front et sa commande « serve ». », pointing to `/selo-flow:setup`; a failed read, « Impossible de lire les apps : {erreur} » with « Réessayer ».

## A card

- **FR-02** — A card reads its project's logo, the app's name (« {projet} · {composant} » until the person names it, FR-05), its description when set, its state « En marche », « Démarrage… », « Arrêté » or « Planté » (`server` BR-01), its URL and « depuis {durée} » while it runs, « Dernière ligne {ligne} » when it crashed, and « Voir dans Serveurs », which opens the servers page.
- **FR-03** — A stopped or crashed app offers « Démarrer », which starts it and the components it needs on the base checkout, launcher « Selo Ops » (`server` BR-02); a running one offers « Ouvrir ici », which opens it inside Selo Ops (FR-07), « Ouvrir dans le navigateur », its URL in a new tab (the default browser from the desktop app, `desktop` FR-12), and « Arrêter », which stops it and the components it needs that no other running component of that checkout needs, asking first as `servers` FR-06 does when one of them belongs to an open session (`server` BR-04); an action under way disables the card's buttons until it ends.
- **FR-04** — While a worktree holds its project's fixed ports, a stopped app reads the line `servers` FR-08 gives (« Ports fixes : un seul checkout à la fois… ») and offers no « Démarrer » (`server` BR-08); a start refused or failed reads its reason under the card as `servers` FR-09 words it (a port held by another program, refused only with fixed ports; any other failure its reason), nothing started; a locked app, its demo running or « Lancé ailleurs » (`server` BR-10, BR-05), offers « Ouvrir ici » and « Ouvrir dans le navigateur » alone, and nothing without a URL known.

## The app inside Selo Ops

- **FR-07** — « Ouvrir ici » shows the app's page over the whole screen, inside Selo Ops, under its name and its URL, with « Ouvrir dans le navigateur » (FR-03) and « Fermer », which comes back to « Apps »; an app whose own answer refuses to be shown inside another page (its `X-Frame-Options`, or its `Content-Security-Policy` `frame-ancestors` allowing less than any page), started by Selo Ops on a loopback address and not locked (FR-04), is shown all the same, through Selo Ops, while Selo Ops itself is opened on a loopback address: only that refusal is lifted, for the pages of the machine's own loopback alone (any other website still refused), no other site's answers ever touched, and only while that app runs; any other refusing app reads instead « Cette app refuse de s'afficher dans une autre page : ouvre-la dans le navigateur. » with « Ouvrir dans le navigateur », never an empty frame; an app that does not answer that check is shown as the browser gets it; the view closes by itself once the app stops, crashes, loses its URL or leaves the list, so that the card's state and its reason read again, and a later start does not reopen it; Échap inside the app goes to the app, « Fermer » stays.

## « Gérer les apps »

- **FR-05** — « Gérer les apps » opens a side panel (full screen below 900 px) listing every app of every project, grouped by project, each with « Afficher », off by default, so that only the apps the person picks show, its name and a one-line description, editable; each change is kept at once in Selo Ops' own data, never in a repository (`server` BR-11).

## Non-goals

- Running an app on a worktree, its journal, « Garder lancé »: the servers page does it (`servers` FR-02).
