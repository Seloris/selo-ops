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

Git hooks in `.githooks/` (enabled once per clone: `git config core.hooksPath .githooks`) run `scripts/rebuild-dist.mjs` after each commit, merge or pull on `main`, detached: it rebuilds `api/dist` and `web/dist` when their folder changed (what the desktop app's « Build » mode runs: « Redémarrer l'API », or `selo --restart` from a shell, picks them up; `selo --mode build|dev` switches the mode, `desktop/CLAUDE.md`), and the MSI into `dist/` when `desktop/` changed. First of all, it updates the selo plugins (`project` BR-43): each installation in a lower version than this checkout's `plugin.json`, the person's (`user`) and each project's (`project`, `local`; one whose folder is gone is left alone), goes through `claude plugin marketplace update selo` then `claude plugin update {name}@selo --scope {scope}`, run from the project's folder for a project's (`CLAUDE_BIN`, else `claude`; 2 minutes each), only while Claude Code's « selo » marketplace is this checkout (else one log line); one still behind afterwards, unless its update succeeded saying « is read from its folder » (nothing to update; asked again at each run), is recorded as `pending.plugins` in `rebuild-state.json`, with its output, and tried again at the next run. Its tests use a fake `claude` and a temporary `CLAUDE_CONFIG_DIR`, never the person's. While `.claude/local/rebuild.hold` exists (a landing, « Versioning »), a hook's call only writes `.claude/local/rebuild.pending` and exits, `--force` included, and a build already running stops looping on it; a hold older than 2 hours is ignored (a dead landing); the landing removes it and runs the script once at its end. One build at a time, a failed one keeps the previous output, a changed lockfile waits for `npm ci`; log in `.claude/local/rebuild.log`; `node scripts/rebuild-dist.mjs --force` rebuilds all three.
