---
description: "api — what an added project needs on the machine, and a selo plugin installed on the person's click. Use when changing the files it covers."
paths:
  - "api/src/features/prerequisites/**"
  - "api/src/seed/demo.prerequisites.ts"
  - "api/test/prerequisites/**"
---

# api — the prerequisites of an add

- **Never the real thing** in a test, a demo or a check by hand: `prerequisiteTools` (Claude Code's program, git's identity) is a required field of `createApp`, with no default. The real git reader is tested on a temporary `GIT_CONFIG_GLOBAL` with `GIT_CONFIG_NOSYSTEM`.
- **Read** (`project` BR-67): plugins from `installed_plugins.json` (user scope alone) and `enabledPlugins` of the user's `settings.json`, never through `claude`; the add checks them (`assertMet`) before its first write. git tells an identity given by folder or branch (`includeIf`) only in a repository: `assertIdentity` checks it again right after the `git init`, undone when it refuses, `git` in the problem saying what is missing.
- **Installed** (`project` BR-68) by `POST /v1/prerequisites/plugins/{name}/install` alone, behind `requireOrigin`: no launch, tick, start nor agent tool calls `install`. No source nor scope from the caller.
- **The marketplace**: `claude plugin marketplace add` silently replaces the source of a known « selo » (Claude Code 2.1.358), moving every plugin installed from it: run only when none is known, or when its folder on this machine is gone.
- **Commands** run from the system's temporary folder: a checkout's own settings may declare a « selo » marketplace elsewhere. The files read afterwards say whether it worked, not the exit code.
