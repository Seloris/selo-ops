---
description: "api — Claude Code's settings file. Use when changing the files it covers."
paths:
  - "api/src/features/settings/**"
  - "api/test/settings/**"
---

# api — Claude Code's settings file

- `{CLAUDE_CONFIG_DIR or ~/.claude}/settings.json`: read when « Réglages » opens and on each sessions list (each model's auto-compact threshold, `session` BR-52); the save writes its `env` block's `SELO_` keys only. Tests and the demo use their own, in a temporary folder: never the person's.
- A project's « File de test » setting: `test-queue.md`; its « Merge »: `landings.md`; its « Archivage des sessions mergées »: `SELO_AUTO_ARCHIVE` in the same file (`isAutoArchiveOn`), read by Selo Ops alone, never by the plugin.
