import type { components } from "../../../api/schema.d.ts";
import type { MessageKey } from "../../../shared/lib/i18n/index.ts";

type ChangelogMode = NonNullable<components["schemas"]["SettingsOverview"]["manifest"]>["changelog"];

export interface FileGroup {
  // From the selo home; "" for the home's own files.
  folder: string;
  files: string[];
}

// projects FR-34: the companion's files grouped by folder, the home's own files first, then each folder in order; the
// files of a folder by name.
export function filesByFolder(paths: string[]): FileGroup[] {
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const cut = path.lastIndexOf("/");
    const folder = cut < 0 ? "" : path.slice(0, cut);
    groups.set(folder, [...(groups.get(folder) ?? []), path.slice(cut + 1)]);
  }
  const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...groups.keys()].sort(byName).map((folder) => ({ folder, files: (groups.get(folder) ?? []).sort(byName) }));
}

const CHANGELOG_KEYS: Record<ChangelogMode, MessageKey> = {
  file: "projects.config.changelog.file",
  fragments: "projects.config.changelog.fragments",
  "fragments-keep": "projects.config.changelog.fragmentsKeep",
};

// projects FR-32: « Fichier », « Fragments », « Fragments conservés ».
export const changelogModeKey = (mode: ChangelogMode): MessageKey => CHANGELOG_KEYS[mode];
