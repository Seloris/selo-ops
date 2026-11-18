# List readability

Pages: `sessions-live`, `workbench` · Domain: `dev-agent`, `project` · Components: `web`

## Spec delta
A `~` line quoting pieces between `…` on both sides replaces each piece in place, the rest of the text unchanged.
- sessions-live + FR-109 — A dev agent's row, compact row and card (FR-11, FR-82, FR-13), and its agent row of FR-103, stand apart from the other sessions as the bug monitor's do (FR-98): the dev agent's icon before its request and a stripe at their left edge over a light tint, in the dev agents' own blue, which neither the working blue of « En cours » (FR-10), the bug monitor's colour, a type of work, a pin nor a bug status uses, so that the person finds each project's dev agent at a glance; a state that tints its row (FR-10) keeps its tint under the stripe.
- sessions-live + FR-110 — A landing session (`session` BR-47) whose landing gave its version (FR-105, not « prévue ») shows « v{version} » on its row, compact row and card, in monospace after its type of work, so that the person reads which version each landing produced without opening it; a planned version, or none, shows nothing there.
- sessions-live ~ FR-91 — « …as its own row (FR-11, FR-82) indented one step per level after a « ↳ », its project shown when it differs;… » → « …as its own row (FR-11, FR-82) indented one step per level, a guide line in the indent joining it to its parent (a vertical line per level down the parent's children, an elbow to each child, the line stopping at the last one), on a lighter tint than a top-level row, its project shown when it differs, the parent's request in bold while its children show, so that the person sees at a glance which sessions form one tree;… »
- sessions-live ~ FR-82 — « …a project block's header holds its name, its branch, its count « à traiter » and its count of sessions on one line;… » → « …a project block's header holds its name, its branch, its count « à traiter » and its count of sessions on one line, then its « + » (FR-12), « Agent dev » (FR-101) and « Atelier » (FR-106) buttons, as when the list is not compact;… »
- sessions-live ~ FR-106 — « …shows while the project has a landing entry or an idea (`project` BR-07, BR-08) and the list is not compact (FR-82), wears… » → « …shows for every project Selo Ops lists (`project` BR-01), the list compact or not (FR-82), wears… »
- workbench ~ FR-01 — « …then two segments « À lander · {n} » and « Idées · {n} », the one chosen kept… » → « …then three segments « À lander · {n} », « Idées · {n} » and « Journal », the one chosen kept… »
- workbench + FR-12 — « Journal » shows the project's changelog as the Projects page's « Journal des changements » does (`projects` FR-18), read again every 5 s, its « Blueprint » link opening that blueprint in the Projects page's side panel (`projects` FR-10), the Atelier closed, so that the person reads what landed where they land it.

## Business decisions
- Dev agent's colour → its own cobalt blue, apart from the sky blue of « En cours », the monitor's indigo and the landing cyan (the person asked for blue; the working blue already means « running »).
- Landing version in the list → on the landing session's row only, once landed; a planned version stays in the detail (the person asked for the version of a landing that landed).
- « Atelier » visibility → every listed project, compact or not, not only those with an entry or an idea (the Journal must be reachable; selo projects all keep a changelog; no API change).
- Journal's « Blueprint » link → opens the Projects page on that blueprint, the Atelier closed (the Atelier has no side panel; an inert link would read as « gone »).
- Sub-session tree → guide lines and a lighter child tint replace the « ↳ » (the person cannot tell the nesting apart).

## Technical defaults
- No api stage: the changelog comes from the existing project file endpoint and `landingVersion` already reaches each session.
- Dev agent tokens `--dev-agent`, `--dev-agent-soft` in overrides.css, light and dark in each palette block holding `--monitor`; web `CLAUDE.md`'s Design gets its line.
- Workbench reuses projects' `ChangelogTimeline`, `useProjectChangelogQuery`, `changelog.ts`; the Atelier's `tab` reads `changelog`; web `CLAUDE.md`'s « Across features » names that import, and the sessions page reads the projects' query whatever the list's width.
- Compaction is a look: rows' vertical padding and gaps tightened, a thin separator between top-level trees and none inside a tree, the two lines of FR-11 kept.
- The guide lines' last-child knowledge and the row's shown version are pure helpers of `sessionView.ts`, tested.

### Decided during build
- Guide lines past depth 3 → drawn at depth 3, as the indent is capped there; a parent's bold reads the real depth (shortcut: a fourth level reads as a sibling of the third; upgrade when trees that deep appear).
- `workbenchBadgeOf` → removed: « Atelier » now shows for every listed project, its badge read inline from the project's « Prêt » count.
- Dev agent tokens → `--dev-agent` #0047ab light, #4d82ff dark (soft tints at 9 % and 15 %), apart from `--mark` and `--working`.
- Compact block header → its counts and buttons wrap under the name and branch when the narrow list lacks room, the name cut with « … ».
- Indent step below 900 px → 8 px (6 px before), so that the guide lines and their elbow stay readable.
- Journal's « Blueprint » → opens `/projects?project=…&file=…`, the Projects page's other address parameters (search, filters) not kept.

## Stages
1. web — `feat(list-readability): web — dev agent stripe, sub-session tree, landed version, Atelier journal`

## Tests
- api: none, untouched.
- web: Vitest — the tree helper marks each child's last sibling and its ancestors' open guides at depths 1 to 3; the shown version is the landed one, none when planned, none for a non-landing session; workbench `tabOf` reads `changelog`, unknown values back to « À lander ».
- browser: demo at 1440, 1100 and 390 px: dev agent rows striped blue, distinct from a running dot and the monitor; a parent with children and grandchildren shows its guide lines in list and compact rows; a session opened, each block header keeps « + », « Agent dev », « Atelier »; Atelier « Journal » shows the timeline and its « Blueprint » opens Projects; a landed landing row shows « v{version} » (the demo may seed none: then checked against the helper's test only, said in the report).

## Progress
- [x] Stage 1 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged
