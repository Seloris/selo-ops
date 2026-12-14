# selo-flow

A plugin of this repository; the rules of the repository are in the root `CLAUDE.md`.

```component
kind: lib
stack: claude-plugin
commands:
  build: claude plugin validate .
  test: node --test "tests/*.test.mjs" "../../scripts/plugin-version.test.mjs"
  land: node ../../scripts/plugin-version.mjs
```
