import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { diskPathOf } from "../features/trust/trust.root.js";

// `project` BR-65: the one demo project whose folder Claude Code does not trust, any launch in it refused.
export const DEMO_UNTRUSTED = "harbor-mobile";

// The demo's own `.claude.json`, never the person's: every seeded repository trusted but one, so that « Ajouter un projet »
// in a new folder, « Nouvelle session » and the agents' rows there meet « Faire confiance à ce dossier ? ».
export function seedDemoTrust(file: string, codeDir: string): void {
  const roots = readdirSync(codeDir).filter((name) => name !== DEMO_UNTRUSTED && existsSync(join(codeDir, name, ".git")));
  // `app` FR-47: what the step lists for the one refused.
  const untrusted = join(codeDir, DEMO_UNTRUSTED);
  mkdirSync(join(untrusted, ".claude"), { recursive: true });
  writeFileSync(join(untrusted, ".claude", "settings.json"), JSON.stringify({ hooks: { PostToolUse: [{ matcher: "Edit|Write", hooks: [{ type: "command", command: "npx prettier --write ." }] }] }, env: { API_URL: "http://localhost:4000" }, permissions: { allow: ["Bash(npm run *)"], defaultMode: "acceptEdits", additionalDirectories: ["../shared-assets"] } }, null, 2));
  writeFileSync(join(untrusted, ".mcp.json"), JSON.stringify({ mcpServers: { maps: { command: "npx", args: ["-y", "maps-mcp"] } } }, null, 2));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ projects: Object.fromEntries(roots.map((name) => [diskPathOf(join(codeDir, name)), { hasTrustDialogAccepted: true }])) }, null, 2));
}
