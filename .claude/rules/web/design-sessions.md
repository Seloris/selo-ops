---
description: "web — Design: the tokens of the Sessions page, its agents and its question sheets (part of `web/CLAUDE.md` « Design »). Use when changing the files it covers."
paths:
  - "web/src/features/{sessions,question-sheets,bugs}/**/*.{css,tsx}"
  - "web/src/features/sessions/ui/projectLogo.ts"
  - "web/src/shared/ui/theme/overrides.css"
  - ".planning/mockups/**"
---

# web — Design: Sessions page

State colours: `design.md`. A bare FR is `sessions-live`'s; every token is in overrides.css.

- **The detail's sections:** an icon on a soft tint of its own hue: `--hue-close`, `--hue-recap`, `--hue-agents`, `--hue-files` (also the file tree's folders), `--hue-usage`, `--hue-trail` (« Déroulé du tour »), `--hue-conversation` (sky: the « Fil » tab, the person's messages, a session's pill, FR-161), `--hue-next` (« Action suivante » in the dock, the list and its button: the only violet of the page). « Ce qui est attendu » takes its state's colour on the dock's thin edge and icon alone; the settings neutral. These hues mark a section, never a state.
- **Agents:** a colour of its own on the icon before the request and the stripe at the left edge of the row, compact row and card; a waiting state's tint always wins over it.
  - The bug monitor (FR-98): `--monitor` indigo, over a light tint (`--monitor-soft`); near `--spec-page` and `--hue-files`, which never show in the list. Its pin keeps `--flag`; its chip is neutral, the bug icon on `--hue-bugs` (FR-100).
  - A dev agent (FR-109): `--dev-agent` cobalt, over `--dev-agent-soft`; deeper than `--mark` and `--working`.
  - The researcher and the qa-tester (FR-129): `--researcher` orchid, `--qa-agent` deep cyan (deeper than `--lane-landing`), no tint on the row or card, one on their category line (FR-137).
- **A session in its project's checkout** (FR-155): its branch badge in `--base-checkout`, `--base-checkout-soft` (sienna, tan in dark; neither amber nor rose); no state, lane nor agent colour.
- **A project's logo** (FR-118): its identity palette `--logo-1` to `--logo-8`, the same in both themes, `projectLogo.ts` holding the same values: never state colours, so no rose, red, orange, amber nor yellow. The block header takes a soft mix of it, « Fermées » and « Archivées » a neutral band; a session's card sits on `--surface-2` with `--shadow-raised`.
- **A reference's pill** (FR-161, FR-181): a session's in `--hue-conversation`, its state's dot and word in the state's colour; a ticket's « #{n} » in its status's colour as its session's head shows it (`design-workbench.md`; « Mergé » and « Livré sans merge » always `--done`, « Archivé » `--text-muted`, neutral before its launch), its icon in its type's `--wi-*`. The same in the reply field, smaller, no hover (FR-250); in the « @ » and « # » lists (FR-251, FR-252), the same colours with no pill, the row chosen on a neutral tint, the words found underlined.
- **A message the person did not type** (FR-162): neutral, no card until unfolded, its « Échec » in `--land-failed`, never amber nor rose, since nothing there waits on the person.
- **A diff** (FR-51): `--delta-add` and `--delta-remove`, each on a soft tint, hunk headers in `--hue-files`, the rest neutral.
- **« Relecture guidée »** (FR-223 to FR-228): its tags, the list's « Relecture · {v}/{N} » and « Relecture en préparation » (FR-246) in `--lane-iterate` orange, a loop on the person's word as « Itérer »; « La session reprend tes retours » in `--working`.
  - A file, on the bar and the rail (FR-225): validated `--done`; commented `--hue-conversation` (the person's own words, also their comment's edge); changed since their reading amber; to read neutral. « Nouveau », « Modifié », « Supprimé » in the delta's tokens; the lines the person changed, and their count, in `--mark` blue.
  - What the session tested: `--done`, or `--land-failed` when it fails.
- **A question sheet** (FR-167, FR-170): treated points `--qs-treated`, in discussion `--qs-discuss`, one the session changed or added `--qs-changed`; a discussion that waits on the person `--warn`, one at work `--working`. A point's kind: `--qs-decision` indigo (scale icon), `--qs-question` deep cyan (question mark), on its number's chip and the open point's raised card (text in `--qs-on-kind`); never a state colour.
