minor: the export reads the done footer's Review line

Selo Ops' ticket #259 (its blueprint `2026-12-14-review-loop.md`): selo-flow ends a work with `Review: {none|functional|code|functional+code|plan} — {reason}` right after the footer's commit lines, and Selo Ops shows « Review attendue » or « Terminé » from it.

- **`scripts/footer.mjs`** reads the line into `done.review`, `{ kind, reason }` (`reason` null when the line has none); an unknown kind stays an ignored line, the footer kept. Cases in `tests/fixtures/footer-cases.mjs` (each kind, no reason, an unknown kind).
- **The export** (`scripts/ops.mjs`): each run carries `review`, from its done footer, null otherwise; the phase stays `job-done` whatever the kind, so an older Selo Ops still shows the run done. `docs/revamp-2.0.0/ops-export.md` documents the field.

Version {version}.
