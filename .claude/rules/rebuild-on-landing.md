---
description: "Rebuild on landing. Use when changing the files it covers."
paths:
  - "scripts/rebuild-dist.mjs"
  - "scripts/land.mjs"
  - "scripts/bump-version.mjs"
  - ".githooks/**"
  - "api/src/features/builds/**"
---

# Rebuild on landing

Git hooks in `.githooks/` (enabled once per clone: `git config core.hooksPath .githooks`) run `scripts/rebuild-dist.mjs` after each commit, merge or pull on `main`, detached: it rebuilds `api/dist` and `web/dist` when their folder changed (what the desktop app's « Build » mode runs: « Redémarrer l'API », or `selo --restart` from a shell, picks them up; `selo --mode build|dev` switches the mode, `desktop/CLAUDE.md`), and the MSI into `dist/` when `desktop/` changed. While `.claude/local/rebuild.hold` exists (a landing, « Versioning »), a hook's call only writes `.claude/local/rebuild.pending` and exits, `--force` included, and a build already running stops looping on it; a hold older than 2 hours is ignored (a dead landing); the landing removes it and runs the script once at its end. One build at a time, a failed one keeps the previous output, a changed lockfile waits for `npm ci`; log in `.claude/local/rebuild.log`; `node scripts/rebuild-dist.mjs --force` rebuilds all three.
