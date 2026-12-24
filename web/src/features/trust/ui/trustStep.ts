import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// app FR-47, FR-48: « Faire confiance à ce dossier ? ». Pure: no React.

export type RefusedFolder = components["schemas"]["RefusedFolder"];
export type Declared = components["schemas"]["DeclaredByFolder"];

const named = (name: string, run: string) => (run === "" ? name : t("trust.item", { name, run }));

// What the root's Claude Code files declare, the kinds it has none of left out.
export function declaredGroups(d: Declared): { label: string; items: string[] }[] {
  const groups: [MessageKey, string[]][] = [
    ["trust.kind.hooks", d.hooks.map(({ event, matcher, run }) => (matcher === null ? named(event, run) : t("trust.hook", { event, matcher, run })))],
    ["trust.kind.commands", d.commands.map(({ setting, command }) => named(setting, command))],
    ["trust.kind.mcpServers", d.mcpServers.map(({ name, run }) => named(name, run))],
    ["trust.kind.allowRules", d.allowRules],
    ["trust.kind.permissionModes", d.permissionModes],
    ["trust.kind.extraFolders", d.extraFolders],
    ["trust.kind.envNames", d.envNames],
    ["trust.kind.plugins", d.plugins],
  ];
  return groups.filter(([, items]) => items.length > 0).map(([key, items]) => ({ label: t(key), items }));
}

// « Rien de déclaré à la racine »: never said while a file could not be read.
export const isNothingDeclared = (d: Declared): boolean => d.unreadable.length === 0 && declaredGroups(d).length === 0;

const OWN_REFUSALS = new Set(["trust_config_missing", "trust_config_unreadable", "trust_config_busy", "trust_not_recorded", "trust_home_folder", "not_found"]);

export function trustErrorText(code: string | null, message: string): string {
  if (code !== null && OWN_REFUSALS.has(code)) return t(`trust.error.${code}` as MessageKey);
  return message || t("trust.error.unknown");
}

// app FR-47: a launch refused because Claude Code does not trust its folder asks the person, and goes again on their yes
// (« Faire confiance » or « Réessayer »), as many times as it is refused so; « Annuler » leaves the refusal.
export async function sendAskingTrust<R extends { error?: { code?: string; untrusted?: RefusedFolder } }>(send: (isAgain: boolean) => Promise<R>, ask: (folder: RefusedFolder, isAgain: boolean) => Promise<boolean>): Promise<R> {
  let result = await send(false);
  for (let isAgain = false; ; isAgain = true) {
    const folder = result.error?.code === "folder_not_trusted" ? result.error.untrusted : undefined;
    if (folder === undefined || !(await ask(folder, isAgain))) return result;
    result = await send(true);
  }
}
