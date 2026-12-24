# selo-flow

A plugin of this repository; the rules of the repository are in the root `CLAUDE.md`.

```component
kind: lib
stack: claude-plugin
commands:
  build: claude plugin validate plugins/selo-flow
  test: node --test "plugins/selo-flow/tests/*.test.mjs" "scripts/*.test.mjs"
```

`agents/implementer.md`, `planner.md` and `tester.md` hold the core of `reference/rules.md` word for word, so that a step's agent does not read it: a change of `rules.md` is copied there in the same commit (`tests/rules.test.mjs` compares them).
