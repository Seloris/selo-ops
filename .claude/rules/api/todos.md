---
description: "api — the to-do list. Use when changing the files it covers."
paths:
  - "api/src/features/todos/**"
  - "api/test/todos/**"
  - "api/src/seed/demo.todos.ts"
---

# api — the to-do list

- `.planning/todo.md` of the base checkout (`todo` BR-01 to BR-05), read on each request and again before each write: read, changed and written in one synchronous step, temporary file then renamed. A section without a valid `- Id:` is kept as it is and skipped. Never committed.
- An idea converted: the item written first, then its line removed from `.planning/ideas.md`, so that a failure loses nothing.
- `- Size:` holds the size, its quota shares (written for a reader, always read from the size, `estimateOf`) and `estimated` or `chosen`; an old duration stays in their place, never rewritten.
- The estimate: one `claude -p` on Haiku with no tool, its answer by `--json-schema` from the zod schema that validates it, in the OS temp folder so that no project's CLAUDE.md is read; 60 s, not awaited by the route, its session hidden from the sessions outside selo while it runs, `isEstimating` in memory.
- Tests use a fake estimator (`todoRuns`), the demo a fixed one: never `claude`.
