import type { components } from "../../../api/schema.d.ts";
import { t, tn, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { FLOW } from "../../settings/ui/settingsForm.ts";

type ChangelogMode = NonNullable<components["schemas"]["SettingsOverview"]["manifest"]>["changelog"];
type LocalSettings = components["schemas"]["SettingsOverview"]["localSettings"];
// What the project's own file sets (`settings` BR-08, BR-38, BR-41, BR-42).
type OwnSettings = Pick<components["schemas"]["ProjectSeloSettings"], "values" | "outputStyle" | "isTestQueueOn" | "isAutoArchiveOn">;
type Levels = components["schemas"]["FlowLevels"];

// projects FR-31: the window's sections in order, « Fichiers du compagnon » for a detached project only.
export type SectionId = "places" | "review" | "flow" | "repo" | "config" | "companion";
export const sectionsOf = (isDetached: boolean): SectionId[] => ["places", "review", "flow", "repo", "config", ...(isDetached ? (["companion"] as const) : [])];

const MARK_LINE = 48;
// projects FR-31: the section in view, the last one whose top (from the content's visible top, in order) passed a line
// near the top; over the scroll's last screen the line slides to the bottom, so that the sections the scroll's end
// shows, whose tops never reach the top, are each marked in turn, the last one at the end. Unscrolled, the first one.
export function sectionInView(tops: [SectionId, number][], height: number, scrolled: number, remaining: number): SectionId {
  // Over the last screen of scroll, or the whole scroll when shorter.
  const range = Math.min(height, scrolled + remaining);
  const slide = range <= 0 ? 0 : Math.max(0, 1 - remaining / range);
  const line = MARK_LINE + Math.max(0, height - MARK_LINE) * slide;
  let shown = tops[0]?.[0] ?? "places";
  for (const [id, top] of tops) if (top <= line) shown = id;
  return shown;
}

// projects FR-38, FR-39: the manifest against its last commit, in the repository that holds it; null while unread.
export function manifestStateText(isUncommitted: boolean | null, isDetached: boolean): string | null {
  if (isUncommitted === null) return null;
  if (isUncommitted) return uncommittedText(isDetached);
  return t(isDetached ? "projects.places.a.sameCompanion" : "projects.places.a.same");
}

export const uncommittedText = (isDetached: boolean) => t(isDetached ? "projects.repo.uncommittedCompanion" : "projects.repo.uncommittedProject");

export interface PlaceLine {
  text: string;
  tone: "ok" | "warn" | "muted";
}

// The flow settings in `settings` BR-32's order, « Branche cible » last.
const SETTINGS = [...FLOW.map((f) => ({ key: f.key, name: f.name })), { key: "SELO_TARGET" as const, name: "target" }];
const labelOf = (name: string) => t(`settings.flow.${name}.label` as MessageKey);
// « Verbosité des agents », « File de test » and « Archivage des sessions mergées », beside the flow settings (`settings`
// BR-38, BR-41, BR-42), last.
const TOTAL = SETTINGS.length + 3;
const setLabelsOf = ({ values, outputStyle, isTestQueueOn, isAutoArchiveOn }: OwnSettings) => [...SETTINGS.filter((s) => values[s.key] !== null).map((s) => labelOf(s.name)), ...(outputStyle.value === null ? [] : [t("settings.outputStyle.label")]), ...(isTestQueueOn ? [t("settings.flow.testQueue.label")] : []), ...(isAutoArchiveOn ? [t("settings.flow.autoArchive.label")] : [])];

// projects FR-26: the settings this project's file sets.
export const changedCount = (settings: OwnSettings) => setLabelsOf(settings).length;
export const flowHeadText = (changed: number) => (changed === 0 ? t("projects.flow.head", { count: TOTAL }) : `${t("projects.flow.head", { count: TOTAL })} · ${tn("projects.flow.changed", changed)}`);

// projects FR-38, `settings` BR-10: place B, absent, or the settings it sets by name (`settings` null while unread), and
// whether git ignores it (null: git could not say).
export function localSettingsLine(local: LocalSettings, settings: OwnSettings | null, isUnreadable: boolean): PlaceLine {
  if (!local.isPresent) return { text: t("projects.places.b.absent"), tone: "muted" };
  const set = settings === null ? [] : setLabelsOf(settings);
  const head = isUnreadable
    ? t("projects.places.b.unreadable")
    : settings === null
      ? t("projects.places.b.present")
      : set.length === 0
        ? t("projects.places.b.none")
        : tn("projects.places.b.set", set.length, { names: set.join(", ") });
  const git = local.isIgnored === null ? "" : ` · ${t(local.isIgnored ? "projects.places.b.ignored" : "projects.places.b.notIgnored")}`;
  return { text: `${head}${git}`, tone: isUnreadable || local.isIgnored === false ? "warn" : "ok" };
}

const SHOWN = 3;
// projects FR-38: place C, the values « Hérité » shows, counted, the first three named.
export function inheritedLine(inherited: Levels): string {
  const held = SETTINGS.flatMap((s) => {
    const value = inherited[s.key];
    if (value === null) return [];
    const word = s.key === "SELO_TARGET" ? value : t(`settings.flow.${s.name}.${value}` as MessageKey);
    return [`${t(`projects.places.c.short.${s.name}` as MessageKey)} ${word}`];
  });
  // « Verbosité des agents » is always one more, past the names shown.
  return t("projects.places.c.values", { count: held.length + 1, names: `${held.slice(0, SHOWN).join(", ")}${held.length > SHOWN ? "…" : ""}` });
}

// projects FR-38: the companion's remote, its scheme dropped.
export const remoteText = (remote: string) => remote.replace(/^[a-z+]+:\/\//u, "");

// projects FR-39: a refused or failed read or save of the base branch, by its code.
const BASE_BRANCH_REFUSALS: Record<string, MessageKey> = {
  landing_running: "projects.repo.error.landingRunning",
  branch_under_test: "projects.repo.error.branchUnderTest",
  manifest_missing: "projects.repo.error.manifestMissing",
  git_failed: "projects.repo.error.gitFailed",
  manifest_write_failed: "projects.repo.error.writeFailed",
  validation_failed: "projects.repo.error.notLocal",
  not_found: "projects.repo.error.notFound",
};
export const baseBranchErrorText = (code: string | null) => t(BASE_BRANCH_REFUSALS[code ?? ""] ?? "projects.repo.error.unknown");

// projects FR-26, `settings` BR-41: why « File de test » is refused, any other failure in the API's own words.
const SETTINGS_REFUSALS: Record<string, MessageKey> = {
  // The branch in the detail.
  branch_under_test: "projects.settings.error.branchUnderTest",
  plugin_missing: "projects.settings.error.pluginMissing",
  plugin_too_old: "projects.settings.error.pluginTooOld",
};
export function settingsErrorText(code: string | null, detail: string): string {
  const key = SETTINGS_REFUSALS[code ?? ""];
  return key === undefined ? detail : t(key, { branch: detail });
}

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
