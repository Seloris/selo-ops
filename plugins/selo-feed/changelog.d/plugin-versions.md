minor: a session's selo plugin versions and a project's selo version in the export

Selo Ops compares the selo plugins' versions of each session and each project with the version being developed in selo-ops (blueprint `2026-12-21-plugin-versions.md`, `project` BR-38 to BR-40, `session` BR-101). The session file only gave `writtenBy`, the selo-feed that last wrote it, never the versions the session loaded; the project file never gave the manifest's `selo` field.

- **The session file**: `plugins`, `{ "{name}": "{version}" }`, written at a `SessionStart` of source `startup` or `resume` (a resumed session loads the plugins installed now), kept by a compaction or a clear: each `{name}@selo` of Claude Code's `installed_plugins.json`, the install of the session's checkout (or of its main checkout) before the user's, another project's never; selo-feed's own version as loaded. A session started before {version} has none. `pluginsOf(root)` in `ops.mjs`.
- **The project file**: `manifest.selo`, the manifest's `selo:` version, `null` when absent. Additive, no schema bump.

Version {version}.
