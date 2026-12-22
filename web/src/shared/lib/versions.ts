import type { components } from "../../api/schema.d.ts";
import { t } from "./i18n/index.ts";

export type VersionState = components["schemas"]["VersionState"];

const parts = (version: string | null | undefined): number[] | null => {
  const match = version ? /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim()) : null;
  return match ? match.slice(1).map(Number) : null;
};

// `project` BR-39: a version compared with the developed one; « Inconnue » when either is unknown or not three numbers.
export function versionStateOf(version: string | null | undefined, developed: string | null | undefined): VersionState {
  const a = parts(version);
  const b = parts(developed);
  if (a === null || b === null) return "unknown";
  const diff = a.map((n, i) => n - (b[i] ?? 0)).find((d) => d !== 0) ?? 0;
  return diff < 0 ? "behind" : diff > 0 ? "newer" : "upToDate";
}

// The state's colour: amber behind, green up to date, blue newer, neutral unknown (`.claude/rules/web/design.md`).
export const VERSION_COLORS: Record<VersionState, string | undefined> = {
  behind: "var(--warn)",
  upToDate: "var(--done)",
  newer: "var(--working)",
  unknown: undefined,
};

// `project` BR-40: the command that brings a project « En retard » up to date, copied, or launched by « Mettre à jour » (BR-44).
export const SETUP_UPDATE = "/selo-flow:setup update";

export const versionStateText = (state: VersionState) => t(`versions.state.${state}`);

// A version beside the developed one: its state, its colour, the developed version shown only when behind.
export function versionCompareOf(version: string | null | undefined, developed: string | null | undefined) {
  const state = versionStateOf(version, developed);
  return { version: version ?? null, developed: state === "behind" ? (developed ?? null) : null, state, label: versionStateText(state), color: VERSION_COLORS[state] };
}
