# Session title

Pages: `sessions-live`, `stats`, `workbench` · Domain: `session`, `app`, `desktop`, `researcher` · Components: `api`, `web`

## Spec delta
- session + BR-72 — A session's title, wherever Selo Ops names a session (Sessions live's list, card and detail, the projects page's live sessions, the Stats page's top sessions, the notifications of `app` FR-05 and `desktop` FR-06, a ticket's sessions, a bug report's research), is the first found of: its name (BR-37), prefixed with « #{n} » when it is linked to ticket #n (`ticket` BR-11) and does not already hold « #{n} »; a landing's « Merge {worktree} », a release train's « Merge {premier worktree} +{n−1} » (BR-53, BR-56); its linked ticket's « #{n} {titre du ticket} »; the title of the blueprint its runs name; its first request (its launch's, BR-36, else its first main run's that is not one of Selo Ops' own prompts, BR-10), without the leading slash command (« /selo-flow:pilot »), without the options after its text (« --questions none »), its first sentence only, an empty one reading as BR-10 says; it holds no type of work and is cut at a word within 60 characters, « … » marking the cut; Selo Ops computes it on each read, stores none and asks no model, so that a new prompt or reply never renames the session.
- sessions-live ~ FR-86 — « A named session (`session` BR-37) shows its name in place of its request as its title in the rows, the cards and the centre, the request staying under the name in the card and the centre (« Demande : … ») and whole on hover in a row; the search (FR-07) finds the name and the request alike. » → « A session shows its title (`session` BR-72) in the rows, the cards and the centre, whole on hover when cut; its request (`session` BR-10) shows under the title in the card and the centre (« Demande : … ») when the two differ, and whole on hover in a row; the search (FR-07) finds the title, the name and the request alike. »
- sessions-live ~ FR-19 — « …a named session's request (FR-86) and a note written before (`session` BR-21) sit under it… » → « …the session's request when it differs from its title (FR-86) and a note written before (`session` BR-21) sit under it… »
- sessions-live ~ FR-161 — « …the start of that session's title (its name, else its request, FR-86) cut to about 40 characters… » → « …the start of that session's title (`session` BR-72) cut to about 40 characters… »
- workbench ~ FR-52 — « …its name else its request cut to one line… » → « …its title (`session` BR-72) cut to one line… »
- stats ~ FR-09 — « …request (`session` BR-10), project… » → « …title (`session` BR-72), project… »
- app ~ FR-05 — « …with its request (FR-15)… » → « …with its title (`session` BR-72; FR-15)… »
- app ~ FR-35 — « …and its request, the « Job done »…« Session introuvable » before its request… » → « …and its title (`session` BR-72) as read when it was raised, the « Job done »…« Session introuvable » before its title… »
- desktop ~ FR-06 — « …naming its state and its project, with its request;… » → « …naming its state and its project, with its title (`session` BR-72);… »
- researcher ~ BR-10 — « …the reported session's title being its name, else its request… » → « …the reported session's title being its title (`session` BR-72)… »

## Business decisions
- A name longer than 60 characters (BR-37 allows 80)? → Cut at a word with « … » like any title, whole on hover; the rename limit stays 80 (the request's 60 at most; the person's text is never lost).
- « Demande : … » under the title? → Shown whenever the current request differs from the title, no longer only for a named session (the title is no longer the latest request, which BR-10 keeps for the request line and the search).
- When does a name already carry its ticket? → When it holds « #{n} » as a word anywhere (an orchestrator's « #227 Nom… », a « Fix #227 … » alike), so that no title reads « #227 Fix #227 … ».
- Which first request? → Its launch's, else the first main run's skipping Selo Ops' own prompts (BR-10's list): an orchestrator's launch request, never an events prompt; BR-10 and BR-53 unchanged, the rename (FR-87, « Revenir à la demande » then giving back the computed title) unchanged.

## Technical defaults
- Contract → a `title` string on every session the API returns (list, detail, launched not seen), on Stats' top sessions and on the notification row and push payload, computed by one pure function of `sessions` reused by `stats`, `push` and the research launch; the handoff regenerated; web's own fallback (`name ?? request`, `mergeTitleOf`) removed, `requestText` kept for the request line.
- Ticket link in the API → BR-11 resolved as web's ticket helper does (last recorder wins, a deleted ticket links nothing, BR-13; a ticket handed on, BR-19, read in its origin project), from each project's tickets file through the tickets feature, read again only when the file changes, not on every 5 s refresh.
- Blueprint → the first blueprint its runs name, its title from the export's blueprints list; none found → next source.
- First main run → the oldest run the export keeps (shortcut: drifts if the export ever trims old runs, a launch-less session then retitled; upgrade by storing the first request then).
- Cleaning → a leading `/{name}` or `/{plugin}:{name}` token dropped, the text cut before the first ` --{option}`, the first sentence ending at `.`, `?` or `!` followed by a space, or at a line break; cut at a word within 60 characters, « … » included.

## Stages
1. api — `feat(session-title): api — computed session title on sessions, stats and notifications`
2. web — `feat(session-title): web — the API's title wherever a session is named`

## Tests
- api: each source winning in order; name with and without « #n », held mid-text; landing and train; linked ticket (last recorder, deleted, handed on); blueprint; launch request; first run kept after a reply (no rename); events prompt skipped; command, options, first sentence, image-only and empty requests; 60-character cut at a word; stats and notification rows carry the title.
- web: list, card, detail, chip and ticket sessions read `title`; « Demande : » shown only when it differs; projects page's live sessions and desktop notification use the title; stats row shows it.
- desktop: none (it shows what web sends).
- browser: Sessions live list, card and detail of a ticket session, a named one, a landing and a plain fastlane; reply in a session, title unchanged; Stats top sessions; Projets live sessions; notification centre; at 1440 and 390 px.

## Progress
- [ ] Stage 1 — api
- [ ] Stage 2 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
