# Worker name

Pages: `sessions-live` · Domain: `worker`, `session` · Components: `api`

## Spec delta
- worker + BR-09 — Selo Ops names each worker session it starts « Worker Vérificateur » (`session` BR-37) as soon as Claude Code gives its session id, so that Sessions live shows that name as its title in place of its long first prompt (`sessions-live` FR-86), archived past workers included; the person renames it or clears it as any other name.
- session ~ BR-37 — « A session holds at most one name the person gives it, » → « A session holds at most one name, the one the person gives it or the one Selo Ops gives its worker (`worker` BR-09), »

## Business decisions
- How is the worker told apart? → By the name « Worker Vérificateur » Selo Ops gives it at its launch, shown as a named session's title (`sessions-live` FR-86), its prompt under it (« Demande : … ») (the named-session look already covers the rows, the cards, the centre and the search; no new element).
- Which label? → « Worker Vérificateur », the worker's Remote Control name (`worker` BR-01) (the same words in the Claude app and in Selo Ops).
- Can the person rename or clear it? → Yes, as any name (`sessions-live` FR-87); a cleared name is not given back, only the next worker gets one (the person keeps control, one mechanism).
- Past workers in « Archivées »? → Those started from now on keep their name (names are kept per session); those started before stay as today (Selo Ops kept no record of them).
- A « worker » type of work or tag too? → No (the title suffices; skipped, it would need a contract change and web code).

## Technical defaults
- Where the name is written → by the worker's launch, in the session names store, right after the launch returns a session id, whether or not the session is listed yet (a launch with no job id has no launch row); a launch with no session id gets no name (it is not followed anyway).
- A failed name save → logged, never fails or retries the launch, the worker's state still saved (the worker runs unnamed).
- No contract change, no handoff, no web stage (`sessions-live` FR-86 already renders a name).

## Stages
1. api — `feat(worker-name): api — the « Vérificateur » named « Worker Vérificateur » at its launch`

## Tests
- api: worker watch: a launch returning a session id saves the name « Worker Vérificateur » for it, and the sessions list shows it as that session's name; a launch with no session id saves none; a failing name save keeps the launch and the saved state; the next batch's fresh worker is named too, the archived one keeping its name.
- web: none (no web change).

## Progress
- [ ] Stage 1 — api
- [ ] Review
- [ ] Spec merged
