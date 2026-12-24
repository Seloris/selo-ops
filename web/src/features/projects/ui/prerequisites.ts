import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// projects FR-29, FR-42, FR-43: what « Ajouter un projet » lacks on this machine (`project` BR-67). Pure: no React.

export type Prerequisites = components["schemas"]["Prerequisites"];
export type SeloPluginName = components["schemas"]["SeloPluginName"];
type Plugin = Prerequisites["plugins"][number];
export type Git = Prerequisites["git"];

// « Lancer les sessions en CLI », read with the settings, apart from the rest.
export type CliState = "on" | "off" | "reading" | "failed";

export type Missing = { kind: "claude" } | { kind: "cli" } | { kind: "plugin"; plugin: Plugin } | { kind: "git"; git: Git };

export interface InstallFailure {
  text: string;
  // Claude Code's own message, null when it gave none.
  detail: string | null;
}

// What the window shows and does about them.
export interface AddPrerequisites {
  data: Prerequisites | undefined;
  cli: CliState;
  // Nothing read yet, or another folder's.
  isReading: boolean;
  hasFailed: boolean;
  isFetching: boolean;
  // The plugin being installed, by this window or one closed since.
  installing: SeloPluginName | null;
  installFailure: (InstallFailure & { name: SeloPluginName }) | null;
  isEnablingCli: boolean;
  enableCliError: string | null;
  enableCli(): void;
  install(name: SeloPluginName): void;
  recheck(): void;
}

// `block`: sessions-live FR-60's, which counts settings not read yet as the mode off.
export function cliStateOf(isRead: boolean, block: "cliOff" | "apiDown" | null): CliState {
  if (isRead) return block === null ? "on" : "off";
  return block === "apiDown" ? "failed" : "reading";
}

const PLUGIN_ORDER: SeloPluginName[] = ["selo-flow", "selo-feed"];

// projects FR-42: what git lacks as the add's refusal tells it: read again, the folder no longer a repository, it would
// count as set.
export const withRefusedGit = (data: Prerequisites | undefined, refused: Git | null): Prerequisites | undefined => (data === undefined || refused === null ? data : { ...data, git: refused });

// `project` BR-67: a setup session needs them all, a rescan, whose `cli` is null, selo-feed alone. One not read yet is
// not missing.
export function missingOf(cli: CliState | null, data: Prerequisites | undefined): Missing[] {
  const plugins = PLUGIN_ORDER.flatMap((name): Missing[] => {
    const plugin = data?.plugins.find((p) => p.name === name);
    return plugin === undefined || plugin.state === "ready" ? [] : [{ kind: "plugin", plugin }];
  });
  if (cli === null) return plugins.filter((m) => m.kind === "plugin" && m.plugin.name === "selo-feed");
  const missing: Missing[] = [];
  if (data?.isClaudeFound === false) missing.push({ kind: "claude" });
  if (cli === "off") missing.push({ kind: "cli" });
  missing.push(...plugins);
  if (data !== undefined && !(data.git.isFound && data.git.hasName && data.git.hasEmail)) missing.push({ kind: "git", git: data.git });
  return missing;
}

const gitLack = ({ isFound, hasName, hasEmail }: Git) => (!isFound ? "git" : !hasName && !hasEmail ? "identity" : !hasName ? "name" : "email");

export function missingText(missing: Missing): string {
  if (missing.kind === "plugin") return t(missing.plugin.state === "disabled" ? "projects.prerequisites.pluginDisabled" : "projects.prerequisites.pluginMissing", { name: missing.plugin.name });
  if (missing.kind === "git") return t(`projects.prerequisites.git.${gitLack(missing.git)}`);
  return t(`projects.prerequisites.${missing.kind}`);
}

function nameOf(missing: Missing): string {
  if (missing.kind === "plugin") return t("projects.prerequisites.name.plugin", { name: missing.plugin.name });
  if (missing.kind === "git") return t(`projects.prerequisites.name.git.${gitLack(missing.git)}`);
  return t(`projects.prerequisites.name.${missing.kind}`);
}

// The commands that give git what it lacks.
export function gitCommandsOf({ isFound, hasName, hasEmail }: Git): string[] {
  if (!isFound) return [];
  return [...(hasName ? [] : [t("projects.prerequisites.git.nameCommand")]), ...(hasEmail ? [] : [t("projects.prerequisites.git.emailCommand")])];
}

// projects FR-29: why the prerequisites disable « Ajouter », null when they do not.
export function prerequisiteBlockOf(missing: Missing[], { isReading, hasFailed }: { isReading: boolean; hasFailed: boolean }): string | null {
  const [first] = missing;
  if (first !== undefined) return t("projects.prerequisites.block", { name: nameOf(first) });
  if (hasFailed) return t("projects.prerequisites.unread");
  return isReading ? t("projects.prerequisites.reading") : null;
}

// Why « Installer » is inactive, null when it is not.
export function installBlockOf(isClaudeFound: boolean, installing: SeloPluginName | null): string | null {
  if (!isClaudeFound) return t("projects.prerequisites.claude");
  return installing !== null ? t("projects.prerequisites.installBusy") : null;
}

const OWN_FAILURES = new Set(["install_running", "claude_not_found", "marketplace_add_failed", "plugin_install_failed", "install_timeout"]);
const CLAUDE_REFUSALS = new Set(["marketplace_add_failed", "plugin_install_failed"]);

// projects FR-43: an installation's failure in French by its code, null when the API did not answer.
export function installFailureOf(code: string | null, message: string): InstallFailure {
  const reason = code === null ? "apiDown" : OWN_FAILURES.has(code) ? code : "refused";
  return {
    text: t("projects.prerequisites.failed", { reason: t(`projects.prerequisites.failure.${reason}` as MessageKey) }),
    detail: code !== null && CLAUDE_REFUSALS.has(code) && message !== "" ? message : null,
  };
}
