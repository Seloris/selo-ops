# French changelog

Pages: none · Domain: `project` · Components: `api`, `web` (plus the root `scripts/` tooling, the changelog and the instruction files)

## Spec delta
- project + BR-12 — A changelog entry line reads `- {kind} — {text}`, its kind in French (« Ajouté », « Modifié », « Corrigé ») or in English (`Added`, `Changed`, `Fixed`), both read alike wherever Selo Ops reads an entry (a worktree's fragment, BR-07, the Journal, a PR's detail, a « Récap » card) and shown as written, so that the entries written before the changelog turned French still read.
- project + BR-13 — A commit of the base branch that removes entry lines from the changelog rewrites them (a translation): each line it rewrote keeps, in the Journal (`projects` FR-18), the landing commit and session of the entry it replaced: the same line when the rewrite only moved it, else the one at the same place under the same version heading; and the commit counts as a landed PR (`workbench` FR-26) only for the entries it adds under its own version's heading, so that rewording the changelog never moves its history.
- project ~ BR-11 — « (its landing entry's line while open, the line its commit added once landed) » → « (its landing entry's line while open, once landed its line as the changelog holds it today, the line its commit added when the changelog no longer holds it, BR-13) »

## Business decisions
- Language of the changelog → every entry and fragment in French from now on, kinds « Ajouté », « Modifié », « Corrigé »; all 176 existing entries translated, headings, order and « » labels kept; the intro stays in English, its format line giving the French kinds (request)
- History after the translation → the Journal's « PR » and « Session » links, « Validées » and a PR's detail keep pointing at the work that wrote each entry, never at the translation's landing (BR-13; without it every old entry would link to this work and « Validées » would list one PR of 172 entries)
- Text of an old PR's detail and « Récap » card → its entry as the changelog reads today, in French, like the Journal; the commit's English line only when the changelog no longer holds it (BR-11)
- Version badge of past landing sessions (`sessions-live` FR-105, matched on the English text the landing recorded) → lost for landings before the translation, accepted (archived history; « Validées » and the Journal still give each version; mapping it would add git reads on every refresh)
- Session recaps → already French: they come from each session's done footer and `Status:` line (French by the root `CLAUDE.md` and `language.chat`), Selo Ops writes none and its demo recaps are French; no code change, only the root `CLAUDE.md` says it

### Decided during build
- The two past fix-up commits that already rewrote an entry (`a4355ae`, `a2dce4d`: a landing's conflict markers dropped, one entry moved) → read as rewrites too: they leave « Validées », where they showed as PRs repeating an entry already listed, and the moved line links back to the work that wrote it (BR-13 holds whatever the rewrite; they were landings' fix-ups, not PRs)

## Technical defaults
- Kind check → `scripts/bump-version.mjs` and the API's fragment reader accept the six words; the web Journal parser already maps the French kinds (accents dropped): tests only, like `entryKeyOf`, `changelogLinksOf`, the footer's `Changelog:` line and the « Récap » card, which never read the kind
- Rewrite commit → found by its shape (it removes entry lines; selo never rewrites an entry otherwise), no trailer; its old lines read from a blame of its parent, mapped by version heading and position (a git `--ignore-rev` test put this work's own new entry on an older commit: rejected)
- A PR's detail entries → the Journal's links whose commit is that PR, else the commit's own added lines
- Demo → two entries of the demo changelogs turned French, so the browser test sees both forms
- Instruction files → the root `CLAUDE.md` « Language », « Done footer » and « Specs » lines sit in selo tagged blocks (`setup update` rewrites them): untouched; the untagged « Versioning » block says entries and recaps are French, overriding them, as it already overrides the date heading; `.claude/rules/planning.md` (untagged, but a selo template) edited
- Selo changes to propose (not edited) → `reference/rules.md` « The changelog » (« Written in `language.repo`, the kinds too ») and « End of turn » (`Changelog: {kind} — {text}`), `templates/changelog.md`, `templates/CLAUDE.md` (specs block), `templates/rules/planning.md`, `docs/cheatsheet.md`: a `language.changelog` (or the chat language) for entries and kinds

### Decided during build
- A rewrite's own entries → the entry lines under a version heading the commit adds too (its contiguous added block), read from its own diff, no extra git call (the landing's new version; the others are rewritten lines)
- Rewrite lookup → one first-parent `git log -U0` of the changelog (newest 1000 commits, `shortcut:` in code) per Journal read, then per rewrite one `git show` and one `git blame {sha}^`, cached for the read (one blame plus one log when no rewrite holds a line)
- A line a rewrite only moved (a conflict's markers dropped) → found in the file before it by its own text first, then by place
- Place of a rewritten line → in the file the rewrite left (blame's original line number), so that later entries never shift it; a rewrite merging two entries of a heading pairs the next lines with their neighbours (`shortcut:` in code; a translation never merges)
- Session of a rewritten line → the landing row is matched on the text it replaced, so a recorded developer still wins once the line reads French
- A PR's detail with git failing on the blame → its own added lines, never a 502
- Two equal version headings → a line's place counts the heading's occurrence, so they never share a place (review)
- A kind with a decomposed accent → read as the precomposed one (NFC) by the fragment reader and `bump-version.mjs`, like the web parser (review)

## Stages
1. api — `feat(french-changelog): api — French changelog kinds, history kept across a rewrite`
2. web — `test(french-changelog): web — French and English changelog entries`
3. root — `docs(french-changelog): root — changelog in French, bump-version kinds, rules`

## Tests
- api: fragment reader, French and English entry; real-git Journal: a rewrite commit (translation plus its own entry under a new version) keeps each old line's commit and session, its own entry links to it; « Validées » lists it with its own entry only; PR detail of an old PR shows the French line; `changelogLinksOf` and `entryKeyOf` on French lines
- web: Journal parser on « Ajouté », « Modifié », « Corrigé » and the English kinds; footer `Changelog:` line in French; « Récap » card with a French entry
- root: `bump-version.test.mjs`, fragments in French, in English, a bad kind refused
- browser: demo, Dashboard Projet Journal shows French and English entries with their tags, a PR's detail and its « Récap » card; 390 px and 1440 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — root
- [x] Review
- [x] Browser test
- [x] Spec merged
