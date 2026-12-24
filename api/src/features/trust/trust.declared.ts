import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { isObject } from "./trust.file.js";
import type { DeclaredByFolder } from "./trust.schema.js";

const SETTINGS_FILES = [".claude/settings.json", ".claude/settings.local.json"];
const MCP_FILE = ".mcp.json";
const FILE_MAX = 1024 * 1024;
// Claude Code's settings whose value is a command it runs, on its own or under `command`.
const COMMAND_SETTINGS = ["apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "otelHeadersHelper", "statusLine", "subagentStatusLine", "fileSuggestion"];

const isText = (v: unknown): v is string => typeof v === "string";
const isList = (v: unknown): v is unknown[] => Array.isArray(v);

// `app` FR-47: what a folder's own Claude Code files would run or allow once it is trusted, read as text, never run. A part
// of an unknown shape marks its file as unreadable, so that nothing declared is passed over in silence.
export function declaredBy(root: string): DeclaredByFolder {
  const declared: DeclaredByFolder = { hooks: [], commands: [], mcpServers: [], allowRules: [], permissionModes: [], extraFolders: [], envNames: [], plugins: [], unreadable: [] };
  const unread = (file: string) => {
    if (!declared.unreadable.includes(file)) declared.unreadable.push(file);
  };
  const read = (file: string): unknown => {
    try {
      const path = join(root, file);
      if (statSync(path).size > FILE_MAX) throw new Error("too large");
      return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") unread(file);
      return undefined;
    }
  };

  for (const file of SETTINGS_FILES) {
    const as = <T>(value: unknown, is: (v: unknown) => v is T): T | undefined => {
      if (value === undefined || value === null) return undefined;
      if (is(value)) return value;
      unread(file);
      return undefined;
    };
    const texts = (value: unknown) => (as(value, isList) ?? []).flatMap((item) => as(item, isText) ?? []);
    const settings = as(read(file), isObject) ?? {};
    for (const [event, groups] of Object.entries(as(settings.hooks, isObject) ?? {})) {
      for (const item of as(groups, isList) ?? []) {
        const group = as(item, isObject) ?? {};
        for (const handler of as(group.hooks, isList) ?? []) {
          const hook = as(handler, isObject);
          if (hook === undefined) continue;
          const run = [hook.command, hook.url, hook.prompt].find(isText);
          declared.hooks.push({ event, matcher: as(group.matcher, isText) || null, run: run === undefined ? JSON.stringify(hook) : [run, ...texts(hook.args)].join(" ") });
        }
      }
    }
    for (const setting of COMMAND_SETTINGS) {
      const value = settings[setting];
      const command = as(isObject(value) ? value.command : value, isText);
      if (command !== undefined) declared.commands.push({ setting, command });
    }
    const permissions = as(settings.permissions, isObject) ?? {};
    declared.allowRules.push(...texts(permissions.allow));
    const mode = as(permissions.defaultMode, isText);
    if (mode !== undefined) declared.permissionModes.push(mode);
    declared.extraFolders.push(...texts(permissions.additionalDirectories));
    declared.envNames.push(...Object.keys(as(settings.env, isObject) ?? {}).filter((name) => !declared.envNames.includes(name)));
    declared.plugins.push(...Object.entries(as(settings.enabledPlugins, isObject) ?? {}).flatMap(([name, isOn]) => (isOn === false ? [] : [name])));
  }

  const mcp = read(MCP_FILE);
  const servers = isObject(mcp) ? (mcp.mcpServers ?? {}) : {};
  if ((mcp !== undefined && !isObject(mcp)) || !isObject(servers)) unread(MCP_FILE);
  for (const [name, server] of Object.entries(isObject(servers) ? servers : {})) {
    const { command, args, url, headersHelper } = isObject(server) ? server : {};
    const started = isText(command) ? [command, ...(isList(args) ? args.map(String) : [])].join(" ") : url;
    if (!isText(started)) unread(MCP_FILE);
    declared.mcpServers.push({ name, run: [started, headersHelper].filter(isText).join(" · ") });
  }
  return declared;
}
