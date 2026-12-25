---
description: "web — Design: the tokens of the Projects, Stats, Servers, Apps and LifeOS pages (part of `web/CLAUDE.md` « Design »). Use when changing the files it covers."
paths:
  - "web/src/features/{projects,stats,servers,apps,deliveries,life}/**/*.{css,tsx}"
  - "web/src/shared/ui/theme/overrides.css"
  - ".planning/mockups/**"
---

# web — Design: Projects, Stats, Servers, Apps, LifeOS

State colours: `design.md`. Every token is in overrides.css.

- **Projects:** one `--bp-*` token per blueprint state (projects FR-14), the same in bars, legends, tags and tracks; the section headings' icons on `--hue-progress`, `--hue-blueprints`, `--hue-specs`, `--hue-ideas`, `--hue-debt`; a delta's figures, bar and signs in `--delta-add`, `--delta-change`, `--delta-remove`, never a state colour.
- **An add's guide and its card** (projects FR-45, FR-47): a step's state in its tag and dot, `--done` done, `--working` pulsing at work, `--warn` waiting for the person, `--danger` stopped (they must resume it), a hollow grey to come; the first step not done on `--surface-2`.
- **« Prérequis manquants »** (projects FR-42): its outline and heading in `--warn` (it waits on the person), a failed installation in `--danger`, commands and Claude Code's message in `--font-mono`.
- **« Journal des changements »** (projects FR-18): its icon, line and day nodes on `--hue-changelog` (plum), the newest node filled, with a soft ring; each entry's kind in `--log-added`, `--log-changed`, `--log-fixed`, `--log-other`, in its tag and its dot, never a state colour.
- **Stats** (stats FR-05): section icons and the hovered bar's outline on `--hue-stats`, the four kinds of tokens in `--kind-*` as in the session detail, a type of work in its lane's colour. The chart is drawn by hand in CSS, no chart library.
- **Servers** (servers FR-03 to FR-09): a server's pill in the session states' colours: `--done` running (also Selo Ops' own lines in its journal, FR-11), `--working` pulsing while it starts, a hollow grey ring stopped, `--danger` crashed (also its « Dernière ligne », a refused start and the « Serveurs » tab's count, app FR-03); « Lancé ailleurs » neutral with a `--done` dot; « Code modifié depuis le démarrage » and a « Garder lancé » given up in `--warn`. Its URL, its session's link and « Ouvrir » in `--accent`; the base checkout's chip in `--base-checkout`.
- **Apps** (apps FR-02 to FR-04): as the servers page; « APPS » of the wordmark in `--brand-suffix`, as « OPS ».
- **LifeOS** (app FR-38, FR-39, `life` FR-01): its fuchsia `--life`, `--life-soft` for « LIFEOS » of the wordmark and a note's `[[lien]]`, dashed when no note has its title; an Area's identity colour `--id-1` to `--id-4` on its dot, its filing tags and its project cards' top edge, never a state colour.
  - A to-do's due day: late `--danger`, today `--warn`, any other neutral. The reminder's toast in `--warn` (it waits on the person), its row in the notification centre neutral, a bell in place of a logo. The space switch's « Code » count amber, « LifeOS »'s neutral. A vault that cannot sync, or conflicts, in `--danger`.
