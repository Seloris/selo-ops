---
description: "api — Claude Code's trust of a folder: read before a launch, given on the person's click. Use when changing the files it covers."
paths:
  - "api/src/features/trust/**"
  - "api/src/seed/demo.trust.ts"
  - "api/test/trust/**"
---

# api — a folder's trust

- **Never the person's own `~/.claude.json`** in a test, a demo or a check by hand: `claudeConfigFile` is a required field of `createApp`, with no default; `vitest.config.ts` moves the home of every test process to a temporary one.
- **Read** (`project` BR-65, `assertTrusted`): in `launchSession` and `launchSetup`, before anything is held or started; whatever moves something before its launch checks it first (a recreation, the bug monitor's reset, « Validé », « Merger sans test », a merged work's corrections). A new launch path that writes before it launches does the same. The root comes from the files (`trustRootOf`), no git process; a worktree counts as its main checkout's only when that one names it back.
- **Keys**: the path as the disk writes it, `/` between the names, compared exactly (Claude Code 2.1.358 refuses another case).
- **Written** (`project` BR-66, `trust.file.ts`) by `POST /v1/refused-folders/{id}/trust` alone, which takes an id of a refusal, never a path, and a request with an `Origin`: under Claude Code's own `.claude.json.lock`, never broken, the file compared again just before the rename, then read back. No launch, tick nor agent tool calls `trust`.
- **The notice** (`app` FR-48) is raised by every refusal but those of a request with `X-Trust-Step`, whose page opens the step itself. Hidden, it comes back for another launch (`ask`), never for the same one tried again: a check before a launch names its action and its target (`merge {worktree}`), never one constant for all.
- **The terminal**: `cmd.exe /c start` (a detached child has no console), the program's full path looked for in PATH alone, the folder as working directory: Windows would first look for `claude` in the folder not trusted yet. `NoDefaultCurrentDirectoryInExePath` goes with it: npm's `claude.cmd` calls `node` by its bare name, which cmd.exe looks for in the folder first.
