# Ticket and session references as pills

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

In a session's thread and in its « Répondre » field, `#304` shows as the ticket's pill and `@{id}` as the session's; « @ » and « # » open a list to pick from; the agent always receives the plain text. Ticket #304.

## Spec delta
- session + BR-114 — A reference is written « @{id} » for a session, its full id, and « #{n} » for a ticket: it is what copying one gives and what the agent receives, never its pill's label; every tool of BR-76 that takes a session's id takes it with or without its « @ ».
- sessions-live ~ FR-161 — « In every message of the thread (the person's text, … a session's full id or its first 8 characters, plain or as inline code, … is a chip with the start of that session's title … », its full id in its tooltip; … an id in a code block or a link stay as written. » → « In every message of the thread (the person's text, a queued message (FR-151), … a session's full id or its first 8 characters, with or without a leading « @ », plain or as inline code, … is a pill with the session icon, the start of that session's title … », then its state as a dot and its word (`session` BR-02), its full id in its tooltip; … an id in a code block, a link or a web address stay as written, their « @ » kept. »
- sessions-live ~ FR-181 — « … is a link, its tooltip « Ouvrir le ticket #{n} · {titre} », a click opening … » → « … is a pill with its type's icon and « #{n} » in its status's colour (FR-214, FR-215), green once « Mergé » or « Livré sans merge », grey once « Archivé », its tooltip « Ouvrir le ticket #{n} · {titre} · {statut} » (« Review attendue » or « Plan à relire » while a review waits, `workbench` FR-76), a click opening … »; « … one in a code block, inline code or a link, … » → « … one in a code block, inline code, a link or a web address, … »
- sessions-live ~ FR-148 — « … copies the session's id with the toast of a copy, … » → « … shows « @{id} » beside it in grey and copies it (`session` BR-114) with the toast of a copy, … »
- sessions-live ~ FR-71 — « … and a text field named and hinted « Ta réponse », one line high, … no more than 2000 characters typed, … » → « … and a text field named and hinted « Ta réponse », its references shown as pills (FR-250) and picked from a list (FR-251, FR-252), one line high, … no more than 2000 characters typed, a reference counting as the text it sends, … »
- sessions-live + FR-250 — In the field of « Répondre » (FR-71), a reference FR-161 or FR-181 recognises shows as the same pill in the place of its text, at once when pasted, dictated or picked from a list, once the next character ends it or the field loses the focus when typed; a click on it opens nothing, « Retour arrière » or « Suppr » next to it removes it whole, « Annuler » (Ctrl+Z) brings it back, and copying or sending the text gives the reference as `session` BR-114 writes it.
- sessions-live + FR-251 — « @ » typed in that field at its start or after a space or an opening bracket opens, over the field and as wide as it, the list of the open sessions but this one, its project's first, then the other projects', the last active first, each with its title, its state and « {projet} · {branche} · {âge} »; what is typed after « @ » keeps those whose title, project or branch holds every word, accents and case aside, « Aucune session ne correspond à « {texte} ». » when none does; ↑ and ↓ choose, Entrée or a click inserts the session's reference and a space, Échap, a line break or the cursor leaving it closes the list, the text typed kept, and Échap then closes nothing else.
- sessions-live + FR-252 — « # » typed in the same places opens the same list with the tickets of the session's project not archived, those « Mergé » last, the highest number first, each with its type's icon, « #{n} », its title and its status; what is typed keeps those whose number starts with it or whose title holds every word, « Aucun ticket ne correspond à « {texte} ». » when none does, and a space right after « # » closes it, so that a Markdown heading is typed as before; it does not open while the project's tickets cannot be read.
- sessions-live + Non-goal: « References as pills in any other text field than the detail's « Répondre » (the reply under a row, FR-126, an answer to a wait, a new session's request): they keep the plain text, which the thread then shows as pills. »

## Mockup
[The thread, the field, the « @ » list, the pills' states, the menus, 360 px, light theme](../mockups/2026-12-22-reference-pills.html) (plate 11: option A, the dot and the word, is the one chosen; B is not built)

## Business decisions
- The short « Répondre » unfolded under a row of the list (FR-126) → plain text for now, the detail's field alone has pills (the mockup draws that one; the thread shows the pill once sent).
- Which sessions « @ » lists → every open one, agents, sub-sessions and sessions of unchecked projects included, never the session itself nor a launch not seen yet; a closed or archived one is not listed, but its reference pasted is a pill.
- Which tickets « # » lists → all but the archived ones, « Mergé » last; an archived one typed or pasted is still a grey pill.
- A number being typed → a pill only once the next character comes, so that #30 never takes the place of #304 on its way.
- The « @{id} » shown beside « Copier l'identifiant » → added in the three menus, as the validated mockup draws it.

## Technical defaults
- Field: library or own code → CodeMirror 6 (`@codemirror/state`, `view`, `commands`): its document is the plain text itself, so sending, copying, the draft and the limit need no conversion, and a pill is only a decoration over it, which its own deletion removes whole (read in its code); MIT, released on 2026-12-22, 86 kB gzipped measured against 115 for Lexical (0.x) and 111 for Tiptap, whose documents are trees to turn back into text; IME, undo and touch are its own. Own code over `contenteditable`: IME, undo and paste to rewrite. A layer over the textarea: a pill cannot be another width than its text. Monaco, already here: far heavier, poor on a phone.
- `@{id}` through Claude Code → Stage 1 starts with one real send: a throwaway session resumed by the launcher's own arguments with `@{its id}` first, then inside a sentence with a `#n`; kept when the transcript holds the prompt word for word, once, with no file attached nor error, and the agent quotes it back; the session is then stopped and archived. Fallback: the launcher alone drops the « @ » before a full session id as it resumes, the screen, the copy and the queue unchanged (the thread draws the bare id as the same pill), and the build adds the `~ BR-114` line.
- One rule of recognition → one pure module for the thread, the queued messages and the field; the « @ » is swallowed only when its id is a pill; a fenced code block in the person's own text is now left out too, as is a web address.
- States, titles and tickets → the queries the page already polls, archived tickets included (already read there); a full id the list does not hold, in the field or a queued message too, goes through the thread's existing lookup; no new route.
- Agent tools → the « @ » dropped where the input is parsed (`childId`, `afterSessionId`), so the comparisons and the published input schemas stay as they are.
- The field → a component of its own in `shared/ui`, no feature word, given how to recognise and draw a pill; `TextArea` stays for every other field; dictation's insertion goes behind a small interface both share, the microphone, its limit and its notes unchanged.
- What CodeMirror does otherwise → a dropped or pasted file is left to « Joindre » (it would read it as text), its Ctrl+Entrée gives way to the send, Tab leaves the field, spell checking is on, text beyond 2000 characters is cut as the textarea does, and the page's one-key shortcuts and the row's right click treat it as a text field.
- Draft → as today: kept while the detail is open and on a failed send, cleared once sent; the dock still sizes and measures the field.
- The list → `listbox` with `aria-activedescendant`, about five rows then it scrolls, kept in the window, its press never blurring the field; Ctrl+Entrée sends as typed even while it is open.
- Accessible name of a pill → its tooltip's words, with the title and state for a session; in the field, the ticket's without « Ouvrir ».
- Colours → the tokens in place (`--hue-conversation`, `--wi-*`, the steps' and states'), no new one; the rule goes in the web design notes.

### Decided during build
- The real send of `@{id}` through Claude Code (2.1.356, one send, haiku, the launcher's own launch, stop and resume code) → kept as written, no fallback, no `~ BR-114` (the prompt `@{id} is this very session. Compare @{id} with #304, …` is in the transcript word for word, once, with no file or mention attachment and no error, and the agent quoted it back whole).
- That send's limits → the resume started a copy under a new id, the prompt read there: the test script resumed 0.45 s before Claude Code's daemon had let the stopped job go (its log), the race `session` BR-29's wait exists for, the likely cause rather than the « @ »; a resume under the same id with an « @ » was not seen, the one send being spent. Its folder was under this worktree's `api/.data`, Claude Code refusing an untrusted temp folder; both sessions stopped, their files removed rather than archived (their export was redirected, nothing of them in Selo Ops' own; their live status files may have listed them there for some seconds).
- `hand_off`'s `source.sessionId` → takes the « @ » too (BR-114 says every tool of BR-76 that takes a session's id); one leading « @ » is dropped, never two.
- The demo's references → a harbor-mobile session of its own, at work in the background with its queue, and a twin of the same title (the only demo project with tickets; the long conversation's project has none).
- A ticket « Mergé » or « Livré sans merge » with no session of its own → green too, where FR-214's chip is neutral, so that it never looks archived (as the mockup's plate 10; `~ FR-181` refined above).
- A ticket whose review waits → its pill says « Review attendue » or « Plan à relire » in place of its step, as the mockup draws it, and « {étape} · {n}e passage » otherwise.
- A session named only as a message's sender (FR-162), unknown to the list → its pill without a state, as today no lookup of its own; on a narrow thread that line's pill takes up to 240 px instead of 150, its state's word being whole.
- What is an e-mail → an id right after or right before an « @ » that a letter, a digit, « _ », « % », « + » or « - » touches is text, its short form included (`lea@c6d37c64` was a chip until now); a doubled « @ » too.
- A web address → `http://`, `https://` or `www.` up to the next space; a fenced block never closed runs to the text's end, as Markdown reads it; a file path still shows its id as a pill.
- The state of a session found by the lookup → the one read once, not polled (an old archive's does not move); the list's own always wins.
- CodeMirror's versions → `@codemirror/state` 6.7.6, `view` 6.44.2, `commands` 6.11.2, exact, each package they bring over 14 days old too, none with an install script (`view` 6.44.3 and 6.44.4 are too recent).
- When a typed reference counts as ended → at the next character typed anywhere or once the field loses the focus; moving the cursor alone ends nothing, so that a number can be corrected in its middle.
- « Annuler » after a pill's removal → an undo step of its own, never joined to what was typed just before; a sent reply leaves nothing to undo.
- The field's text → its own, given at each change and emptied by the form once sent, rather than a controlled value: a render late by one key would undo it.
- The « Dicter » button → a component around any field (`Dictated`), each field putting the text heard at its own cursor; the text areas behave as before.
- « @ » or « # » already in the text or pasted → opens nothing, only typed does; once closed (Échap, the cursor gone, the focus lost, the message sent), a list opens again only on a new sign typed.
- « ## » → closes the « # » list as a space right after « # » does, so that every heading level is typed as before.
- Nothing to list and nothing typed yet (no other open session, no ticket) → no list, rather than « … ne correspond à «  » »; a word typed then says it.
- What is typed, across title, project and branch → each word may be found in any of the three (« ledger mars »); the words found in the title are underlined, as the mockup draws them.
- A reference that would pass the 2000 characters → not inserted, the text typed kept, rather than cut into an unknown id; its space alone goes first.
- The list's width and side → the field's whole width (FR-251; the mockup caps it at 560 px), always above it, under it only when the room above is under 120 px and there is more below; it follows the field as it grows, rather than closing on a scroll.
- ↑ on the first row and ↓ on the last → go round; Entrée with nothing found is a line break, as typed.
- « Annuler » after a pick → back to what was typed, the list closed.
- The list read again and sorted anew while open → the row chosen stays the same session or ticket, the first one included, so that Entrée inserts the one read.

## Stages
1. api — `feat(reference-pills): api — a session's id taken with its @ by the agent tools, checked through Claude Code`
2. web — `feat(reference-pills): web — tickets and sessions as pills in the thread, the id copied with its @`
3. web — `feat(reference-pills): web — the reply field shows its references as pills`
4. web — `feat(reference-pills): web — the lists @ and # open in the reply field`

## Tests
- api: each tool with `@{id}`, `{id}` and an unknown `@` id (still `403`), `afterSessionId` too, the published schemas unchanged; the fallback's rewrite when it is taken (a full id alone, an e-mail and `@file` untouched); the demo gains a thread and a queued message citing known, unknown and archived ones, and two open sessions of the same title.
- web: recognition (with and without « @ », short id, unknown, e-mail, fence, inline code, web address, `#30` then `#304`), the pill's colour and words per status and state, the list's order, filter and opening places, the edits as pure state (delete whole, undo, limit, dictation inserted, text given back).
- browser: at 1280 px and 360 px, both themes: the thread and « En attente », a click on each pill, typing, pasting, Backspace, undo, copy, « @ » and « # » by keyboard and by click, Échap keeping the session open, a file pasted and dropped, six lines then scrolling, Ctrl+Entrée, the three menus' copy; compared with the mockup. By hand by the person: a real dictation and an IME.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — web
- [x] Stage 4 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
