import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";

// projects FR-28, FR-29: what « Ajouter un projet » offers and refuses. Pure: no React.

export type FolderKind = components["schemas"]["FolderKind"];
export type AddKind = components["schemas"]["AddProject"]["kind"];
export type AddMode = components["schemas"]["AddProject"]["mode"];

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

// projects FR-29: why « Ajouter » is disabled, null when it is not; `cliBlock` is sessions-live FR-60's.
export function addBlockOf(path: string, isSessionNeeded: boolean, cliBlock: "cliOff" | "apiDown" | null): string | null {
  if (path.trim() === "") return t("projects.add.emptyPath");
  if (isSessionNeeded && cliBlock !== null) return t(cliBlock === "cliOff" ? "sessions.new.cliOff" : "sessions.new.apiDown");
  return null;
}

// `project` BR-30: the folder kept by a refused trust is a repository now: the same add goes on with it as an existing one.
export const resumedAdd = <A extends { kind: AddKind }>(add: A): A => ({ ...add, kind: "existing" });

const OWN_REFUSALS = new Set([
  "path_not_absolute",
  "not_a_folder",
  "folder_missing",
  "folder_not_new",
  "detached_to_attached",
  "selo_feed_missing",
  "already_listed",
  "add_in_progress",
  "cli_launch_off",
  "quota_near",
  "claude_not_found",
]);

// projects FR-29: a refusal or a failure in the page's own words, by its code; another, the API's message.
export function addErrorText(code: string | null, message: string): string {
  if (code !== null && OWN_REFUSALS.has(code)) return t(`projects.add.refused.${code}` as MessageKey);
  return t("projects.add.failed", { message: message || t("projects.page.errorUnknown") });
}

// « Setup selo lancé dans {dossier} »: the folder's last segment, as the session's own name says it.
export const folderNameOf = (path: string): string => path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || path;
