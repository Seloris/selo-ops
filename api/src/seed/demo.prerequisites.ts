import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SELO_PLUGIN_NAMES } from "../features/prerequisites/prerequisites.schema.js";
import type { PrerequisiteTools } from "../features/prerequisites/prerequisites.tools.js";

// DEMO_PREREQUISITES: `missing`, both plugins and git's identity missing; `no-claude`, Claude Code not found either;
// `git-elsewhere`, git's identity set for other folders alone, which only a folder just initialised tells.
const MODES = ["missing", "no-claude", "git-elsewhere"] as const;
export type DemoPrerequisites = (typeof MODES)[number] | undefined;
export const demoPrerequisitesOf = (value: string | undefined): DemoPrerequisites => MODES.find((mode) => mode === value);

export const DEMO_INSTALL_DELAY_MS = 2_000;

interface Installs {
  plugins: Record<string, { scope?: string }[]>;
}
interface Settings {
  enabledPlugins?: Record<string, boolean>;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
const writeJson = (file: string, value: unknown) => writeFileSync(file, JSON.stringify(value, null, 2));

// `project` BR-67, BR-68: the demo's prerequisites, in its own files alone: never `claude`, never the person's configuration.
// The first installation of selo-feed fails, and git's identity is there once both plugins are.
export function createDemoPrerequisites({ claudePluginsFile, claudeSettingsFile }: { claudePluginsFile: string; claudeSettingsFile: string }, mode: DemoPrerequisites, delayMs = DEMO_INSTALL_DELAY_MS): PrerequisiteTools {
  const keyOf = (name: string) => `${name}@selo`;
  const isInstalled = (name: string) => (readJson(claudePluginsFile) as Installs).plugins[keyOf(name)]?.some((i) => i.scope === "user") === true;
  if (mode === "missing" || mode === "no-claude") {
    const installs = readJson(claudePluginsFile) as Installs;
    for (const name of SELO_PLUGIN_NAMES) installs.plugins[keyOf(name)] = (installs.plugins[keyOf(name)] ?? []).filter((i) => i.scope !== "user");
    writeJson(claudePluginsFile, installs);
  }
  let hasFeedFailed = false;
  return {
    hasClaude: () => Promise.resolve(mode !== "no-claude"),
    gitIdentity: (folder) => {
      const isSet = mode === "git-elsewhere" ? folder === null || !existsSync(join(folder, ".git")) : SELO_PLUGIN_NAMES.every(isInstalled);
      return Promise.resolve({ isFound: true, hasName: isSet, hasEmail: isSet });
    },
    runPluginCommand: async (args) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (args[0] === "marketplace") {
        const file = join(dirname(claudePluginsFile), "known_marketplaces.json");
        const known = existsSync(file) ? (readJson(file) as Record<string, unknown>) : {};
        writeJson(file, { ...known, selo: { source: { source: "directory", path: args[2] }, installLocation: args[2] } });
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      const key = args[1] ?? "";
      if (key === keyOf("selo-feed") && !hasFeedFailed) {
        hasFeedFailed = true;
        return { exitCode: 1, stdout: "", stderr: `Failed to install plugin "${key}": EBUSY: resource busy or locked` };
      }
      const installs = readJson(claudePluginsFile) as Installs;
      writeJson(claudePluginsFile, { ...installs, plugins: { ...installs.plugins, [key]: [...(installs.plugins[key] ?? []), { scope: "user", installPath: join(dirname(claudePluginsFile), "cache", key), version: "3.27.0" }] } });
      const settings = readJson(claudeSettingsFile) as Settings;
      writeJson(claudeSettingsFile, { ...settings, enabledPlugins: { ...settings.enabledPlugins, [key]: true } });
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  };
}
