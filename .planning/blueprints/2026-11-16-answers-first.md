# Answers first

Pages: `sessions-live` · Domain: `session`, `app` · Components: `api`, `web`

## Spec delta
- app ~ FR-17 — « … holds the switch « Je suis au téléphone » (below 640 px its phone icon alone, named on hover), off when nothing turned it on, the same on every device and read again every 5 s; on, it reads in amber, and its hover says … ; it sets the phone mode (`session` BR-32); a save that fails shows the toast « Mode téléphone non enregistré » with its reason, the switch staying as read. » → « … holds the switch « Répondre dans Selo Ops » (below 640 px its phone icon alone, named on hover), on unless the person turned it off, the same on every device and read again every 5 s; off, it reads in amber, so that the unusual state stands out; on, its hover says … ; it sets the phone mode (`session` BR-32); a save that fails shows the toast « Réglage des réponses non enregistré » with its reason, the switch staying as read. »
- session ~ BR-32 — « … waits up to 9 min 30 for an answer before Claude Code shows its dialog; off, absent or unreadable, they show in Claude Code as usual and read-only in Selo Ops. » → « … waits up to 9 min 30 for an answer before Claude Code shows its dialog; Selo Ops turns it on when it starts and finds no setting, so that it is on until the person turns it off; off or unreadable, they show in Claude Code as usual and read-only in Selo Ops. »
- session ~ BR-33 — « … a permission's is allow, or deny with an optional message to Claude; texts are trimmed, at most 2000 characters. » → « … a permission's is allow, or deny with an optional message to Claude; either may instead be released, so that the plugin stops waiting and Claude Code shows its dialog at once; texts are trimmed, at most 2000 characters. »
- sessions-live ~ FR-74 — « … « Réponds dans Claude Code : mode téléphone désactivé » when the plugin did not wait, … » → « … « Réponds dans Claude Code : réponses dans Selo Ops désactivées » when the plugin did not wait, … »
- sessions-live ~ FR-75 — « … a permission shows « Autoriser », and « Refuser » with an optional field « Message pour Claude »; … « Réponse envoyée » in place of the wait's controls until it goes; … » → « … a permission shows « Autoriser », and « Refuser » with an optional field « Message pour Claude »; every wait also shows « Répondre dans Claude Code », which releases it (`session` BR-33) with no confirmation; … « Réponse envoyée » in place of the wait's controls until it goes; released, the toast « Relâchée · réponds dans Claude Code » and the same text in place of its controls until it goes; … »

## Business decisions
- Default → on, written by Selo Ops when it starts and finds no setting (selo-feed unchanged; a machine without Selo Ops keeps Claude Code's dialogs, since no one could answer)
- Release → per wait, « Répondre dans Claude Code », the session's next waits back in Selo Ops (the person's choice; works with selo-feed 3.1.0 as it is)
- Wording → « Répondre dans Selo Ops », toast « Réglage des réponses non enregistré », read-only reason « … réponses dans Selo Ops désactivées » (« Je suis au téléphone » no longer fits a default)
- Amber → on the switch while off, the unusual state; waits keep their own state colours, « à traiter » and push

## Technical defaults
- Default on → the API writes `{schemaVersion: 1, phone: true, at}` at start when `remote.json` is absent, atomically as `PUT /v1/remote`; never on `GET`, never over an existing or unreadable file
- Release → `POST /v1/sessions/{id}/waits/{stamp}/answer` with `{release: true}`, written as `{stamp, release: true}`: the hook finds neither `answers` nor `behavior`, prints nothing (`outputOf` → null) and removes the pending file; the 409 checks of an answer; `release` with an answer in the same body is a 400
- Contract → ops-export §9 does not state that an answer without `answers` or `behavior` releases: a line to add in the selo-feed repo, out of this work
- i18n → the keys keep their names, only their values change
- Risk → `remote.json` on while Selo Ops is down: every question at the PC waits 9 min 30 (accepted; the switch turns it off)

### Decided during build
- Stage commits → both stages' code landed in `ab3ab40` « commit », a commit of the whole tree made outside this build while it waited on other sessions' files; stage 2's own commit carries the regenerated client and this blueprint
- The switch before its first read → on, its default, so it never flashes amber
- Its track while on → mint `--accent` (the active setting); amber only while off
- « Répondre dans Claude Code » → a `quiet` button before the wait's other buttons, in the question and the permission forms

## Stages
1. api — `feat(answers-first): api — the phone mode on by default, a wait released to Claude Code`
2. web — `feat(answers-first): web — « Répondre dans Selo Ops » and « Répondre dans Claude Code » on a wait`

## Tests
- api: start with no `remote.json` → written on; `phone: false` or an unreadable file left as is; release writes `{stamp, release: true}`, no `.tmp` left, for a question and a permission; release on an answered, gone or past-deadline wait → 409; `release` with `answers` or `behavior` → 400
- web: Vitest on `waits.ts`: the release built and its « Relâchée » state, 409 read as « Déjà résolue »
- browser: demo: the switch reads « Répondre dans Selo Ops », amber once off, back on after a reload; a waiting question and a waiting permission released → toast and « Relâchée · réponds dans Claude Code »; the read-only reason's new text; at 1280, 640 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
