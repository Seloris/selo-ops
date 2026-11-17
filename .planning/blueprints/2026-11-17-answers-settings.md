# Answers settings

Pages: none · Domain: `app`, `settings`, `session` · Components: `api`, `web`

## Spec delta
- app ~ FR-08 — « « Réglages » in the header, between the bell and the theme switch, opens a window, full screen on a phone, read from the file each time it opens (`settings` BR-01): the file's path; « Modèles des agents »: … then « S'applique aux sessions ouvertes après l'enregistrement. ». » → « « Réglages » in the header, between the bell and the theme switch, opens a window, full screen on a phone, read from the file each time it opens (`settings` BR-01): the file's path, then four sections in this order, each saying under its title when it applies: « Réponses » (FR-18) and « Lancement » (FR-13), « Tout de suite »; « Pendant le travail », the switches « Router mes demandes vers pilot » and « Commiter sans me demander », each with its key and value; « Modèles des agents », the preset « Standard » / « Lean » with what each sets, then one line per role (« Planifier », « Implémenter », « Relire », « Exécuter », « Chercher ») with its role, its agent and a menu « Selon le preset ({model}) », opus, sonnet, haiku, fable (`settings` BR-02); these two « Sessions ouvertes après l'enregistrement ». »
- app ~ FR-11 — « « Enregistrer » saves (`settings` BR-03), closes the window and shows the toast « Réglages enregistrés · pour les prochaines sessions »; » → « « Enregistrer » saves (`settings` BR-03), closes the window and shows the toast « Réglages enregistrés », with « · pour les prochaines sessions » when a setting of `env` changed; »
- app ~ FR-12 — « … « Enregistrer » disabled until « Lancer les sessions en CLI » changes (FR-13), … » → « … « Enregistrer » disabled until a setting of « Réponses » or « Lancement » changes (FR-13, FR-18), … »
- app ~ FR-13 — « « Réglages » ends with a « Selo Ops » section holding the switch « Lancer les sessions en CLI » … » → « The « Lancement » section holds the switch « Lancer les sessions en CLI » … »
- app ~ FR-17 — « The header, before the bell (FR-05), holds the switch « Répondre dans Selo Ops » … the switch staying as read. » → « While the phone mode is off (`session` BR-32), the header, before the bell (FR-05), shows « Réponses dans Claude Code » in amber (below 640 px its phone icon alone, named on hover), read again every 5 s, so that the unusual state stands out; a click opens « Réglages » (FR-08); on, nothing shows there. »
- app + FR-18 — The « Réponses » section holds the switch « Répondre dans Selo Ops » (`session` BR-32), « Les questions et permissions de toutes les sessions attendent ta réponse ici avant de s'afficher dans Claude Code », then « Délai avant Claude Code »: 1 min, 3 min, 5 min, 9 min 30 and « Autre », which shows a field in seconds, a value outside `settings` BR-06 refused under the field with « Enregistrer » disabled meanwhile; the delay stays settable while the switch is off; both are usable even when the settings file is unreadable (FR-12) and saved with the others by « Enregistrer » (FR-11).
- settings ~ BR-05 — « « Lancer les sessions en CLI » is a setting of Selo Ops itself, off by default, kept in its own data and never in Claude Code's settings file (BR-01), the same for every browser that opens this Selo Ops. » → « « Lancer les sessions en CLI », the phone mode and its delay (`session` BR-32) are settings of Selo Ops itself, never in Claude Code's settings file (BR-01), the same for every browser that opens this Selo Ops: the first off by default, kept in its own data; the phone mode and its delay in the export's folder, where the selo-feed plugin reads them. »
- settings + BR-06 — The delay before Claude Code is a whole number of seconds from 30 to 570, 570 (9 min 30) by default and when the file holds none or an invalid one, since the plugin's waiting hook is killed at 600 s; a value outside is refused and nothing is written.
- session ~ BR-32 — « … and waits up to 9 min 30 for an answer before Claude Code shows its dialog; … » → « … and waits for an answer up to its delay (`settings` BR-06) before Claude Code shows its dialog; … »

## Business decisions
- Who makes the plugin wait the delay? → a separate fastlane on selo-feed (webapp-factory) reads `waitSeconds` from `remote.json`; until then the setting has no effect, the countdown staying true since it comes from the plugin's `waitUntil` (the person's answer).
- Which delays? → 1, 3, 5, 9 min 30 and « Autre » in seconds, 30 to 570 (the person's answer; 600 s hook timeout).
- What stays in the header? → « Réponses dans Claude Code » in amber only while off, opening « Réglages » (the person's answer).
- How is the window laid out? → sections by effect, each saying when it applies, one « Enregistrer » for all (the person's answer).
- Does the phone mode still save at once? → no, with « Enregistrer », like every setting of the window (one save, no mixed behaviour).

### Decided during build
- A delay saved alone over an unreadable `remote.json` → the file is rewritten with the phone mode off, as it was read and shown, and the new delay (the window showed it off; refusing would leave the delay unsettable until the file is fixed by hand).

## Technical defaults
- Storage → `remote.json` gains `waitSeconds`, written beside `phone`, `schemaVersion` stays 1 (additive; an old plugin ignores it).
- Contract → the settings' `seloOps` part gains `phone` and `waitSeconds`, read and saved by `/v1/settings` through the remote service; `PUT /v1/remote` goes (the web was its only caller), `GET /v1/remote` stays for the header.
- Validation → integer 30–570 checked by the API's schema; the web checks the same before « Enregistrer ».
- web `CLAUDE.md` → its Design lines on the header switch rewritten for the amber indicator.

### Decided during build
- `at` in `remote.json` → moves only when the phone mode is saved; a change of the delay alone keeps it (it says when the mode was set).
- `remote.json` written → always with `waitSeconds`, 570 when it held none or an invalid one, the turn-on at start included (one shape of file).
- `GET /v1/remote` → still `{phone, at}`, the delay read by `/v1/settings` only (the header needs the mode alone).
- api `CLAUDE.md` → its « Local run » line on `remote.json` rewritten: the delay, the save through `PATCH /v1/settings`, no `PUT` (it named the route gone).

## Stages
1. api — `feat(answers-settings): api — phone mode and its delay saved with the settings`
2. web — `feat(answers-settings): web — « Réponses » in Réglages, sections by effect, header indicator`

## Tests
- api: settings read gives `phone` and `waitSeconds` (absent or invalid delay → 570); save writes `waitSeconds` keeping `phone` and the reverse; 29, 571, 30.5 → 400, nothing written; an unreadable settings file still saves them; `PUT /v1/remote` gone.
- web: `settingsForm.test.ts` — changes with phone and delay, delay preset vs « Autre », bounds.
- browser: sections in order with their « when » lines; delay 3 min saved, reopened as 3 min; « Autre » 20 → error, « Enregistrer » disabled; switch off saved → amber indicator, click opens « Réglages »; on → indicator gone; 375 px full screen.

## Progress
- [x] Stage 1 — api
- [ ] Stage 2 — web
- [ ] Review
- [ ] Browser test
- [ ] Spec merged
