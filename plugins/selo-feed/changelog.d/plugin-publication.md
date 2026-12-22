patch: the version bump belongs to selo-ops' landing script

The component's `land` command is gone from `CLAUDE.md`: it never ran, the plugins not being components of `selo.yaml`.
`scripts/land.mjs after` folds the fragments and bumps the version instead.
