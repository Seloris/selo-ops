# selo-flow

A plugin of this repository; the rules of the repository are in the root `CLAUDE.md`.

```component
kind: lib
stack: claude-plugin
commands:
  build: claude plugin validate plugins/selo-flow
  test: node --test "plugins/selo-flow/tests/*.test.mjs" "scripts/*.test.mjs"
  land: node ../../scripts/plugin-version.mjs
```
