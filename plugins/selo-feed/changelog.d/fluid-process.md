patch: a fluid process (Selo Ops #314)

- The tests set `TEMP` and `TMP` to the long form of the temp folder first (`tests/long-temp.mjs`): « a plain root is exported without the workflow » failed on a machine whose temp folder has an 8.3 short form.
- `commit-hook.mjs`: selo-flow's copy, which also refuses a landing session's move into a worktree.
- `manifest.mjs`: selo-flow's copy, with the `tester` role (`SELO_MODEL_TESTER`, `SELO_EFFORT_TESTER`, the implementer's when unset).
- The squash of selo-flow's `landing.mjs finish` counts as the session's commit: the script commits by itself, with no `git commit` in the command.
- `spec-check.mjs`: selo-flow's copy, with `--read` (a zone or rules of a sheet alone).
- At a session's end, the project file of a root whose folder has been gone for a week is deleted (`gone.json` keeps since when each was seen gone; a drive not there, a network path or a read that fails is never « gone »), and so is the session's folder under `locks/`: both stayed for ever.

Version {version}.
