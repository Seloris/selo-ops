---
description: "web — Design: the state colours, the shell and what every page shares (part of `web/CLAUDE.md` « Design »). Use when changing the files it covers."
paths:
  - "web/src/**/*.{css,tsx}"
  - "web/src/shared/ui/theme/**"
  - "web/src/shared/lib/versions.ts"
  - ".planning/mockups/**"
---

# web — Design: state colours, the shell (part of `web/CLAUDE.md` « Design »)

Each page's own tokens: `design-sessions.md`, `design-workbench.md`, `design-pages.md`. Every token below that `skin.css` lacks is in overrides.css.

- **Amber (`--warn`, `--warn-soft`) and rose (`--danger`) mark only what waits on the person.** The list is closed:
  - a session awaiting an answer (sessions-live FR-11), « Review attendue » (its reason, its comments' edge, FR-216) and a parent's « {n} review » (FR-220), « Code à relire » (`session` BR-97), a commit proposed in the conversation (FR-85), the « Nouvelle session » window's notice of a folder no project holds (FR-44), the detail's « Archiver » and « Désarchiver » (in « Plus d'actions » on a phone, FR-84);
  - a usage quota's ring (`--warn` from 70 %, `--danger` from 90 %, `--done` under, FR-104) and a session's context gauge (same marks, neutral below, FR-114);
  - in the header, « Réponses dans Claude Code », only while the phone mode is off (app FR-17), and « Quota proche : lancements en pause… », only while the quota holds Selo Ops' starts (app FR-37); the shell's banner of a rebuild left behind (app FR-22) and its notice of a launch refused for trust (app FR-48); « Dicter » while it records, in rose (app FR-19);
  - on the Dashboard Projet, the servers page, LifeOS and a plugin's version: what their own lines say.
- **The other states keep one colour each** (sessions-live FR-10): `--working` blue, a running session; `--done` green, a finished job (a hollow ring of it, an ended turn), also the done footer's card (FR-85) and a « Récap » card's tint and border (`project` BR-11); a hollow grey, closed or archived. A pinned session's pin is `--flag`, a bright yellow, never amber (FR-42).
- **Everything else stays neutral**, except the section hues (`--hue-*`) and the lane tokens (`--lane-*`: `--lane-free` slate, fastlane lime, blueprint teal, pilot violet, `--lane-landing` cyan) of the help (help FR-11), which also colour a session's type of work (sessions-live FR-29, FR-32). A hue or an identity colour marks a section, a page, an agent or a lane, never a state.
- The help's titles carry a short rule in the three lane colours, as a decoration.
- The header's mark and wordmark (app FR-03) take `--brand-*`, never `--accent`; the mark is `public/icon.svg`, `public/icon-{look}.svg` in the other looks (app FR-24).
- **A selo plugin's version** (`project` BR-39, `VersionCompare`, `VERSION_COLORS` of `shared/lib/versions.ts`): « En retard » `--warn` (the person should bring it up to date), « À jour » `--done`, « Plus récente » `--working`, « Inconnue » neutral; never another state colour.
