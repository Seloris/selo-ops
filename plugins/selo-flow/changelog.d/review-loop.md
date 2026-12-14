minor: a review only when useful, the Review line in the footer and on the landing entry

Selo Ops' ticket #259 stops the person only when a work has something to show (its blueprint `2026-12-14-review-loop.md`): « Job done » told nothing of whether the work needed a look, and every landing waited the same way.

- **The triage** (`rules.md`, « Every lane ends the same way »), after the suites and the browser test: a functional review on fixed signals only (a business choice taken without the person, never a technical one, a corrections pass sent by Selo Ops with ` --review`, a review finding or a browser gap left open, ` --force-review`, `SELO_REVIEW=always`); a code review under `SELO_CODE_REVIEW=useful` when the agent judges the change risky (a migration, rights or security, data deleted, an API contract changed, a very large change), always under `always` or ` --code-review`, never under `no` or `open`. It gives one line, `Review: {none|functional|code|functional+code|plan} — {reason}`.
- **The footer** carries that line right after its commit lines (`rules-ops.md`); a plan stopped for its choices gives `Review: plan`. Selo Ops shows a session « Review attendue » for any kind but `none`, « Terminé » otherwise.
- **`landing.mjs add --review "{kind} — {reason}" --review-point "{text}"…`** stores `review: {kind, reason, points}` on the entry (the dash an em dash, an en dash or a hyphen; no reason: null), kept on a re-register without the flag (a `resync`), replaced by a new one; an unknown kind, or a point without `--review`, exits 2. Selo Ops holds an entry whose review waits. Tests in `landing.test.mjs`.
- **Options**: `pilot` takes ` --review` (« À relire ») and ` --code-review` (« Relire le code »), passed on to `fastlane` and `build` as ` --force-review` and ` --code-review` (their ` --review` already carries a finish run's findings).

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version {version}.
