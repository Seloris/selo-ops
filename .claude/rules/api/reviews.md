---
description: "api — a work's review: held, validated, corrected. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.review.ts"
  - "api/test/sessions/sessions.review.routes.test.ts"
---

# api — a work's review

`session` BR-93, BR-94, `project` BR-20, `app` FR-41.

- A run's `review` comes from the export (missing on an older selo-feed: none); an entry's from its landing file: absent, not held; present but malformed or of an unknown kind, held (`isReviewUnreadable`).
- `app_settings`' `reviews`: the validations (run keys `{session}:{run}`, entry keys `entryKeyOf`, newest 500), the passes, the line comments, the reminded runs; written one change at a time.
- An entry whose review is neither `none` nor validated is held whoever asks: `409 landing_held` (« Merger », a train, the dev agent's `land`), skipped by Selo Ops' own landing. Registered again by the landing its validation launched, it keeps its validation.
- `…/review/validate` takes the entry's `sha` shown (else `409 entry_changed`), records, then lands; a refused landing keeps the validation. A plan: its build, as a reply.
- `…/review/corrections` replies `/selo-flow:pilot fix … --review` (a plan: `/selo-flow:blueprint revise …`).
- The reminder: once per run; an entry held under a new commit, once per `{session}@{sha}`.
