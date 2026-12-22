patch: a session records the selo-flow version it loaded, not its installation's (Selo Ops #312)

A session was recorded with the version of `installed_plugins.json`, its project's installation first, while Claude Code reads a plugin of a folder marketplace in that folder (`claude plugin list --json`: `readFromFolder`, `folderVersion`). A project installation left behind marked every new session « En retard ».

- **`plugins` of the session file** (`pluginsOf` in `ops.mjs`): when the « selo » marketplace is a folder of the machine, the version in that folder's `plugin.json`; else, or when it cannot be read, the installed one as before.
- **The pane's header** (`register.tsx`) names the versions the session file gives, the installed ones until it has them.

Version {version}.
