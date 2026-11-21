# Release train

Pages: `workbench` · Domain: `session`, `dev-agent`, `project` · Components: `api`, `web` (plus the root `scripts/` tooling and the instruction files)

## Spec delta
- session + BR-56 — A release train is one landing session (BR-47) of several « Prêt » entries of one project, not orphan (`project` BR-07), started through Selo Ops' launch (BR-24) by the Dashboard Projet (`workbench` FR-35) or the dev agent (`dev-agent` BR-11), in the project's checkout, in auto mode: it lands them oldest first, each worktree's branch squashed into its own commit with no version bump and no `Version:` line, then runs the project's version bump once, folding every changelog fragment into one version, in its own release commit; the rebuild on landing is held during the train and runs once at its end; a branch that conflicts stops the train on it: resolved in its worktree as selo's rules say and squashed again, it and the entries after it stay for a later merge, the branches already landed stay and the version is still bumped once; Selo Ops records the train as the landing of each of its entries (BR-47, BR-49), its parent the one its launch named, never a developing session, its title « Merge {premier worktree} +{n−1} » where BR-53 gives one, and an entry still « Prêt » once its train ended can be landed again.
- workbench + FR-35 — In « File de merge » (FR-25), each waiting entry has a checkbox, and « Tout merger ({n}) », reading « Merger la sélection ({n}) » while at least two are checked, shown while at least two entries wait, starts at once the release train of those entries (`session` BR-56), whatever the mode and the dev agent, with the toast « Merge de {n} PR lancé »; disabled as « Lancer le merge » is, with its hover reasons (FR-11); a refused or failed start says why in the toast « Merge non lancé : {raison} ».
- workbench ~ FR-25 — « …first « Merge en cours » with the worktree of the landing session running now (`session` BR-49)… » → « …first « Merge en cours » with the worktree, or a release train's worktrees (`session` BR-56), of the landing session running now (`session` BR-49)… »
- dev-agent + BR-11 — While two or more of the dev agent's children (`session` BR-38) are in flight at once (open, « En cours » or « Démarrage… », in a worktree with no landing entry yet), Selo Ops holds the land events of BR-07 for its project; once none is in flight (each registered its entry, ended, or waits on the person) or 60 minutes after the first held entry, it sends one event giving the « Prêt » entries to land as a release train (`session` BR-56), with the project's mode as BR-07 says (`auto` now, else the person asked first); the dev agent starts it as its landing child (BR-03); a single entry, or a single child in flight, goes as BR-07 says; the person's « Merger » on an entry (`workbench` FR-04) still sends its own yes.
- project + BR-14 — A release commit (a commit of the base branch that removes changelog fragments, `session` BR-56) is no landed PR itself: each entry it adds counts, in the Journal (`projects` FR-18) and in « Validées » (`workbench` FR-26, FR-27), as landed by the base branch commit that added the fragment holding it, with the release's version, so that a train's works keep one PR each.

## Business decisions
- Button label → « Tout merger » / « Merger la sélection », not « Atterrir tout » (the project glossary: `land` reads « merge » on screen, as « Merger » and « Lancer le merge » do)
- A conflict → the train stops on that branch, resolves it in its worktree and squashes again, but does not land it: a resolution is new code the person may review; the branches before it stay, one bump still made
- Dev agent's « in flight » → an open child « En cours » or « Démarrage… » in a worktree with no landing entry; a child waiting on the person, ended or stopped no longer holds the train (it could wait for hours)
- Stall timeout → 60 minutes after the first held entry, the train goes with the « Prêt » entries, the rest landing later as BR-07 says
- Train in mode `manual`/`supervised` → the dev agent asks the person once for the whole train, then starts it; one child in flight lands as today

### Decided during build
- A train the launch refuses for one entry (launched, not « Prêt », orphan, or gone: a 404) → the dev agent starts it again without that entry, the detail naming it, and a single entry left as its single landing (BR-03's title, body and command) (one refused entry must not block the others; a train takes 2 worktrees at least)
- A session a release train landed → takes its own entry's row for its version (sessions-live FR-105), not the train's first (each work keeps the version its own entry got)
- The entries after a conflicting branch → keep their sent keys: never sent again on their own, they wait for the person's « Merger » or « Tout merger » (the approved « stay for a later merge »; a resolution is new code the person may review)
- A train's landing commit before its release → shown in « Validées » only once the release folded its fragment (its version is known only then)
- The hold's period → opens once two children are in flight, before any entry (a child's own entry takes it out of flight, so two parallel children would otherwise land apart); timed out with children still in flight, the rest go as BR-07 says until none is (the approved « the rest landing later as BR-07 says »)
- A train refused for one entry from « Tout merger » → the toast gives the reason by its code (« Merge déjà lancé… », « Un merge est déjà en cours… »), without naming the entry (`workbench` FR-10: the page's own words; the API's detail is English)

## Technical defaults
- Launch → the existing landing launch takes a list of worktrees (one record per entry, so BR-49 and the dev agent's exclusion work unchanged); any entry not « Prêt », orphan or already launched refuses the whole train (409, its worktree named)
- Train command → the single landing's request (`landingCommandOf`), extended: worktrees in order, step 4 without the « Versioning » bump per landing, then `.claude/local/rebuild.hold` removed, one `node scripts/bump-version.mjs`, release commit `chore(release): {next}` with body `Version: {next}` naming `VERSION`, `.planning/changelog.md` and every fragment folded; no entry: no release commit; a branch that changed `VERSION` itself: no bump
- Rebuild hold → `.claude/local/rebuild.hold` written before the first squash; `rebuild-dist.mjs` called by a hook while it exists records `rebuild.pending` and exits; a hold older than 2 hours is ignored (a dead train); at the end the train removes it and runs `node scripts/rebuild-dist.mjs` when the file exists
- Held land events (BR-11) → computed on the watch's tick from the dev agent's children and the ready entries, the train event keyed by its sorted worktree@sha set, sent once
- Release commit detection (BR-14) → a first-parent commit deleting `.planning/changelog.d/*.md`; its entries mapped to the commit adding each fragment (`git log --diff-filter=A`), « Validées » paging over the expanded list
- Instruction files → root `CLAUDE.md` « Versioning » gets the train (landing steps 1 to 4 deferred to one release commit) and « Rebuild on landing » the hold

### Decided during build
- A build already running when the hold is written → its loop stops re-running on `rebuild.pending` while the hold is fresh, leaving the file for the train's end (otherwise it rebuilds a half-landed main and consumes the pending the train's final run reads)
- `--force` while a fresh hold exists → held too, no bypass (the train's end runs the script after removing the hold; nothing asked for one)
- One record per entry → `session_landings` keyed on session and worktree path, the migration's drop of the old key named by hand (drizzle-kit cannot name it); `setLanded` per row (a train's entries each land their own session)
- Train input → `landing` of the launch takes a list of 2 to 50 worktrees, each once; the page's route `POST /v1/projects/{id}/landings/train` sorts them by `readyAt` (the dev agent's event gives them oldest first)
- « Launched » for a train's entry → only while its session runs (open, not archived, neither « Job done » nor « Arrêtée »), a train being a session with several rows; a single landing keeps BR-49's rule (an entry « Prêt » after its train ended lands again, a single one's shortcut unchanged)
- Train event key → each entry's own `{project}:{worktree}@{sha}:{how}` recorded, not one key per set (an entry sent in a train is never sent again alone, and one sent alone never joins a train)
- Train event → carries the title, the body and the exact command of its launch; the dev agent's rules gain one sentence (the 20 000-character prompt keeps its room)
- Train command → the hold and the rebuild only where the project has `scripts/rebuild-dist.mjs`, the bump through « Versioning » (`node scripts/bump-version.mjs` where it exists): the command serves every project; the hold removed whatever stopped the train
- Train title → launch title « Land {first} +{n−1} », command « Land the release train {first} +{n−1}: … », both read « Merge {first} +{n−1} » by the push (the web's reader in stage 3)
- `runningLanding` → gains `worktrees`, keeps `worktree` (the first) so the web builds between stages
- Release commit (BR-14) → found in one first-parent log of `.planning/changelog.d` (newest 1000, as the rewrites): a commit removing fragment entry lines, each mapped by its text to the newest earlier commit adding it; git failing leaves the release as one PR
- « Validées » paging → a release's PRs kept on one page, the next page starting on the release, so a page may hold fewer than 30
- Demo → atelier-web gains two « Prêt » entries (gift-cards, dark-mode), three in all for the browser test
- Selection → the queue's own state; a checked entry that leaves the queue no longer counts (`trainOf` keeps the checked entries still waiting, in the queue's order)
- A train's `session_landings` rows → `linkedAt` one millisecond apart in the train's order, the list ordered by `linkedAt` (« Merge en cours » lists them in the order they land, PostgreSQL giving no order otherwise)
- A commit folding leftover fragments and adding its own entry (BR-14) → one PR for itself beside one per work it folded, its detail giving its own entries only
- « Tout merger » → beside the queue's title; « Merge en cours » lists a train's worktrees separated by commas; the refusal toast reuses FR-11's « Merge non lancé : {raison} »

## Stages
1. tooling — `tools(release-train): scripts — rebuild on landing held by .claude/local/rebuild.hold`
2. api — `feat(release-train): api — release train launch, dev agent's held landings, release commits mapped to their works`
3. web — `feat(release-train): web — « Tout merger » and selection in the merge queue`
4. docs — `docs(release-train): instructions — release train landing, one bump, one rebuild`

## Tests
- tooling: hook call with a fresh hold writes `rebuild.pending`, builds nothing; a hold older than 2 h is ignored
- api: train launch records one landing per entry and refuses a non-« Prêt » or launched entry; an entry still « Prêt » after its train ended relaunches; two children in flight hold BR-07's events, one train event sent once all registered or after 60 min, one child sends as today; a release commit's entries mapped to their fragment-adding commits in the Journal links and « Validées », with the release's version
- web: checkboxes and « Tout merger » / « Merger la sélection » counts, disabled reasons, toasts; « Merge en cours » lists a train's worktrees
- browser: Dashboard Projet « PR » on the demo with three « Prêt » entries, 1280 px and 390 px

## Progress
- [x] Stage 1 — tooling
- [x] Stage 2 — api
- [x] Stage 3 — web
- [x] Stage 4 — docs
- [x] Review
- [x] Browser test
- [x] Spec merged
