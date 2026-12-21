---
description: "Team memory: shared, versioned project facts that are not obvious from the code, and how to add, promote or remove an entry. Always relevant."
---

<!-- selo:begin memory -->
# Team memory

Shared, versioned memory for every agent and every teammate. It holds stable project facts that are not obvious from the code and not yet covered by a `CLAUDE.md` or another rule file.

## How to use it

- **Add** a one-line entry when you learn a fact the next session would otherwise have to rediscover: the person corrected you, or finding it took real searching. Write the fact and, if useful, why, with the date: `- 2026-09-30 — Fact. Why it matters.`
- **Don't add** one-off task details, anything the code or git history already shows, or personal preferences (those go to your personal memory).
- **Workflow lessons** (how to spec, plan or implement, what the reviewer should check) go into the project's own notes in the relevant component `CLAUDE.md`, or as a change to selo (its skills and rules), not here.
- **Promote** an entry that has become a convention for a component into its `CLAUDE.md` (or a `.claude/rules/` file), and remove it here.
- **Fix or remove** an entry you find wrong or stale; never leave two entries that contradict each other.
- Keep this file under ~50 entries. Changes go through the normal review like any other file.
<!-- selo:end memory -->

## Entries

- 2026-12-16 — Dictation on an RTX 50 (sm_120) needs a whisper.cpp CUDA build with native sm_120 code (`CUDA : ARCHS = 1200` in whisper-cli's log): the official CUDA 12.4 build stops at sm_90, so the driver JIT-compiles its kernels, about 30 s each time its compute cache misses. The host machine's build (CUDA 13.5 from pip wheels, VS 2026 BuildTools) is in `%LOCALAPPDATA%\Programs\whisper.cpp-1.9.6-cuda13-sm120`; a whisper.cpp upgrade must be rebuilt the same way.

<!-- selo:begin known-failing-tests -->
## Known failing tests

Tests that already fail on the base branch, independently of the current work. When a test fails, check this list first: if it is here, do not investigate it or re-run it without your changes to prove it, just mention it in the report. Add a test once you have proven it fails without your changes, as a line under this block's end tag (`- {test} — {why}`; inside the block, `setup update` would drop it); remove it when it is fixed.
<!-- selo:end known-failing-tests -->
- api test/projects/projects.cleanup.routes.test.ts (7 tests), test/projects/projects.stalls.routes.test.ts « is never landed again once its work is on the base branch… », test/sessions/sessions.devagents.routes.test.ts « refuses to change the base branch while a landing session of the project runs… » — fail on an untouched checkout of 398ab677 (2026-12-16); the cleanup ones (2026-12-19) because the OS temp folder reaches git in its 8.3 short form (`SELODE~1`) while `git worktree list` gives the long one, so no worktree reads as under `.claude/worktrees/` (a test's `realpathSync.native` of its folder avoids it).
- selo-feed tests/ops.test.mjs « a plain root is exported without the workflow » — fails on an untouched archive of 07b24d89 (2026-12-21): its temp folder (no `realpathSync.native`) gives `rootKey` the 8.3 short form (`SELODE~1`) while git's top level gives the long one.
