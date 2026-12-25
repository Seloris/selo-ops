import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// projects FR-28, FR-29: what « Ajouter un projet » offers and refuses. Pure: no React.

export type FolderKind = components["schemas"]["FolderKind"];
export type AddKind = components["schemas"]["AddProject"]["kind"];
export type AddMode = components["schemas"]["AddProject"]["mode"];

const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])\s*(\.|$)/i;

// projects FR-29: why a name cannot be a folder's, on Windows' rules, null when it can; an empty one says nothing yet.
export function nameRefusalOf(name: string): string | null {
  if (name.trim() === "") return null;
  // eslint-disable-next-line no-control-regex -- Windows refuses the control characters too
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name)) return t("projects.add.nameRefused.character");
  if (/[. ]$/.test(name)) return t("projects.add.nameRefused.end");
  return RESERVED.test(name) ? t("projects.add.nameRefused.reserved") : null;
}

// projects FR-28: a new project's folder, joined with the parent's own separator; empty while the two give none.
export function newFolderOf(name: string, parent: string): string {
  const base = parent.trim();
  if (base === "" || name.trim() === "" || nameRefusalOf(name) !== null) return "";
  const separator = base.includes("\\") ? "\\" : "/";
  return `${base.replace(/[\\/]+$/, "")}${separator}${name}`;
}

// projects FR-29: why « Ajouter » waits for the two fields of « Nouveau projet », null once they give a folder.
export function newFolderBlockOf(name: string, parent: string): string | null {
  if (name.trim() === "") return t("projects.add.emptyName");
  return nameRefusalOf(name) ?? (parent.trim() === "" ? t("projects.add.emptyParent") : null);
}

// projects FR-28, `project` BR-30: why the folder read cannot be a new project's, under the field to change; null when it can.
export function newFolderErrorOf({ kind, isInRepo }: { kind: FolderKind; isInRepo: boolean }): { field: "name" | "parent"; text: string } | null {
  if (kind === "missing") return isInRepo ? { field: "parent", text: t("projects.add.inRepo") } : null;
  return kind === "empty" ? null : { field: "name", text: t("projects.add.refused.folder_not_new") };
}

// The folder as « Dossier existant » reads it; « Pas un dépôt git : il sera initialisé » for an empty one too (`project` BR-30).
export function folderKindText(kind: FolderKind): string {
  if (kind === "missing") return t("projects.add.refused.folder_missing");
  return t(`projects.add.kind.${kind === "empty" ? "plain" : kind}`);
}

// `project` BR-31: a detached project is never turned back to attached: « Détaché » alone.
export const modesOf = (kind: FolderKind | undefined): AddMode[] => (kind === "detached" ? ["detached"] : ["attached", "detached"]);

// « Attaché » by default, « Détaché » for a detached project, whatever was chosen before it was read.
export function shownModeOf(kind: FolderKind | undefined, chosen: AddMode): AddMode {
  return modesOf(kind).includes(chosen) ? chosen : "detached";
}

// `project` BR-31: a selo project already in the mode chosen is rescanned, every other folder gets a setup session; an
// existing folder not read yet counts as needing one, so that « Ajouter » never promises a launch it cannot make.
export function needsSession(kind: AddKind, folder: FolderKind | undefined, mode: AddMode): boolean {
  if (kind === "new") return true;
  return !((folder === "attached" && mode === "attached") || (folder === "detached" && mode === "detached"));
}

// projects FR-29: why « Ajouter » is disabled, null when it is not; `prerequisiteBlock`: `prerequisiteBlockOf`'s.
export const addBlockOf = (path: string, prerequisiteBlock: string | null): string | null => (path.trim() === "" ? t("projects.add.emptyPath") : prerequisiteBlock);

// `project` BR-30: the folder kept by a refused trust is a repository now: the same add goes on with it as an existing one.
export const resumedAdd = <A extends { kind: AddKind }>(add: A): A => ({ ...add, kind: "existing" });

const OWN_REFUSALS = new Set([
  "path_not_absolute",
  "not_a_folder",
  "folder_missing",
  "folder_unreadable",
  "folder_not_new",
  "detached_to_attached",
  "selo_feed_missing",
  "already_listed",
  "prerequisites_missing",
  "add_in_progress",
  "setup_running",
  "cli_launch_off",
  "quota_near",
  "claude_not_found",
]);

// projects FR-29: a refusal or a failure in the page's own words, by its code; another, the API's message.
export function addErrorText(code: string | null, message: string): string {
  if (code !== null && OWN_REFUSALS.has(code)) return t(`projects.add.refused.${code}` as MessageKey);
  return t("projects.add.failed", { message: message || t("projects.page.errorUnknown") });
}

const FOLDER_REFUSALS = new Set(["path_not_absolute", "not_a_folder", "folder_missing", "folder_unreadable", "network_path"]);

// projects FR-44: a folder the list cannot show, in the page's own words by its code; another failure, the API's message.
export function folderErrorText(code: string | null, message: string): string {
  if (code !== null && FOLDER_REFUSALS.has(code)) return t(`projects.folders.refused.${code}` as MessageKey);
  return t("projects.folders.failed", { message: message || t("projects.page.errorUnknown") });
}

// « Ajout de {dossier} » (projects FR-45): the folder's last segment, as the session's own name says it.
export const folderNameOf = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || path;
