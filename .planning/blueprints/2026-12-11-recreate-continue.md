# Recreate a session: rerun or continue from its handover

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live ~ FR-182 — « « Recréer avec le plugin à jour », in the context menu (FR-165) » → « « Recréer · Réexécuter », in the context menu (FR-165) »
- sessions-live ~ FR-165 — « then « Recréer avec le plugin à jour » when FR-182 offers it, » → « then « Recréer · Réexécuter » and « Recréer · Continuer dans une nouvelle session » when FR-182 offers them, »
- sessions-live + FR-184 — « Recréer · Continuer dans une nouvelle session », offered beside FR-182's item on the same sessions, disabled with its reason on hover (FR-127) while Selo Ops cannot resume the session (`session` BR-28, BR-54), first asks the old session for its handover (`session` BR-80), a toast « La session écrit sa passation… » meanwhile, then does what FR-182 does, the new session's first prompt carrying that handover; a handover not written within 5 minutes, or a turn ending without it, archives nothing and starts nothing, its reason in a toast, and FR-182's refusals hold before the handover is asked, so that the new session resumes where the old one stopped instead of starting over.
- session ~ BR-28 — « on « Revue de code » (`sessions-live` FR-142), » → « on « Revue de code » (`sessions-live` FR-142), on « Recréer · Continuer dans une nouvelle session », to ask its handover (BR-80, `sessions-live` FR-184), »
- session ~ BR-10 — « or sending it its answers (`question-sheet` BR-02, BR-08): while such prompts follow it » → « or sending it its answers (`question-sheet` BR-02, BR-08), nor the one asking it for its handover (BR-80): while such prompts follow it »
- session + BR-80 — The handover a session writes before « Recréer · Continuer dans une nouvelle session » (`sessions-live` FR-184) is asked as a reply (BR-28) carrying its instructions whole, so that it works in any project: in a fixed shape Selo Ops reads, the decisions taken, the person's answers, the work's state, the files in progress (uncommitted, its worktree and branch) and where the work resumes, nothing started or settled meanwhile; Selo Ops reads it in the session's own reply once that turn ended, as a question sheet's (`question-sheet` BR-03), a turn ending without it or malformed, or not ended within 5 minutes, leaving the session neither archived nor replaced; it goes in the new session's first prompt after the old first prompt's request and before its selo command's options, within 10 000 characters (a first prompt leaving less than 1 000 refused before the handover is asked), a cut marked with the old session's id so that the new one reads the rest through Selo Ops (BR-43's placement).

## Business decisions
- How the two modes are chosen → two items of the context menu, no dialog; « Réexécuter » is today's FR-182 (the person's request).
- A busy session, one waiting on a question or a permission, or one no reply can resume → « Continuer » disabled with FR-127's reason; « Réexécuter » stays offered (a handover needs a turn of the old session).
- Handover never written (5 minutes, turn without it, malformed) → nothing archived, nothing started, a toast says why; the old session keeps its turn and can be recreated again (no work lost).
- What the new session gets → the old first prompt with the handover before its options, so that an autonomous run keeps `--worktree` and `--questions` and its skill resumes (pilot resumes a blueprint at its Progress).
- The API's mode absent → « Réexécuter » (compatibility).

## Technical defaults
- Reuse → checked: the dev agent's rotation handover passes state Selo Ops already holds, `qaHandoffs` only records a claimed check: neither carries a context the session writes. Reused: the reply path and its refusals (BR-28, BR-54), the question sheet's request then read at turn end (offset before the request), BR-43's placement (request apart from options, budget, cut mark); not `freeSessionId`, which would make the archived session a child of the new one.
- Storage → no file, no table: the old session's reply in its transcript (still readable archived, BR-27), copied into the new first prompt.
- Route → `POST /v1/sessions/{id}/recreate` gains `mode: "rerun" | "continue"`, optional; `continue` answers once the new session starts (synchronous, the wait capped at 5 minutes, in memory under `recreate_in_progress`; an API restart mid-wait archives nothing); new 409 `handover_missing`, `handover_timeout`; `not_resumable` with BR-54's reason.
- Turn end → the session takes a reply again or waits on the person (a question asked during the handover turn ends it without a handover); CLI mode, quota and project checked before the request.
- Shape → a fixed first line of the reply (`## Handover`) then its sections; anything else is `handover_missing`.

### Decided during build
- Handover's request as the session's request → never (BR-10, as a question sheet's request), else a failed handover renames the old session; kept the person's in the conversation (not among BR-27's titles), as a sheet's request.
- Shape read → the last Claude text of the turn after the request's prompt (found by its request id): first line `## Handover`, and `### Decisions`, `### Answers`, `### State`, `### Files`, `### Resume` all present; else `handover_missing`.
- Turn end → once the request's prompt shows, `replyBlock` neither `working` nor `replied`; `waiting` (a question tool wait) is `handover_missing`; a prompt never shown is `handover_timeout` at 5 minutes.
- `not_resumable` → its detail the session's `replyBlock` (BR-54's reason), for the web to word.
- Cut → the head kept, the mark at the end naming `GET /v1/sessions/{old}/conversation`; budget min(10 000, 28 000 − the command), the first prompt's bound (BR-43).
- Wait → read every 1 s, the 5 minutes by the API's clock (`handoverPollMs`, 5 ms in tests).
- `launches.service.test.ts` → its stubs completed: they failed type-checking since FR-182 (`archive`, `one`, `firstPrompt`, `parents.list`).
- Web `not_resumable` → one fixed reason in the toast, the API's detail unused (the menu already disables « Continuer » with FR-127's reason; the refusal is only a race).
- Web toasts → « La session écrit sa passation… » once the quota's question is past (the request unanswered after 1 s, or the person's « lancer quand même »), then FR-182's « Session recréée » for both modes, or the refusal's reason; the row's archive and recreate items stay disabled while the wait runs.
- Review: handover's turn → the Claude text between the request's prompt and the next person message (a queued one, BR-59, starts another turn); a turn end shown with no text yet read again until the deadline (the export ahead of the transcript).
- Review: budget → computed before the request; below 1 000 (`EXCHANGE_MIN`) `409 handover_no_room`, nothing asked nor archived; the cut kept within it by a `headOf` mirroring `tailOf`.
- Review: the reply's own refusals (`reply_in_progress`, `run_changed`, `held_elsewhere`, `no_job_id`, 502/504 reply failures) → passed through, named in the route's contract, nothing archived; the web words them as any launch failure.
- Review: several recreations at once → each call's outcome through `mutateAsync` (pin carry and toasts kept), the busy rows a set, so that one session's 5-minute wait never loses another's.

## Stages
1. api — `feat(recreate-continue): api — recreate a session continuing from its handover`
2. web — `feat(recreate-continue): web — « Réexécuter » or « Continuer dans une nouvelle session »`

## Tests
- api: first, the pin of today's behaviour: mode absent and `rerun` launch the first prompt alone, archive first (ticket 249: session c443d351 got only that); `continue` sends the handover request, archives only after the reply is read, launches request + handover + options with name, auto mode, model, parent and pin kept; refused with no reply and no archive on a session working, waiting on a question or a permission, closed with its folder gone or held outside the background (BR-54); turn ending without the shape or malformed → `handover_missing`, timeout (fake clock) → `handover_timeout`, neither archiving nor launching; handover over 10 000 characters cut and marked with the old id; CLI off and quota refused before the request.
- web: the menu offers both items on an outdated session, « Continuer » disabled with FR-127's reason when it takes no reply; the mutation sends its mode; toasts for `handover_missing`, `handover_timeout` and success.
- browser: on this worktree's slot or demo only, never the live Selo Ops on 3900: context menu of an outdated session with both items, « Continuer » disabled on a working one with its reason on hover; 375 and 1280 px.
- changelog: fragment `.planning/changelog.d/recreate-continue.md`, `- Modifié — …` in French (fragments-keep), never `changelog.md`.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged
