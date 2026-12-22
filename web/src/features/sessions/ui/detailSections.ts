import type { ConversationMessage } from "../data/conversation.ts";
import { isTodo, type Session } from "../data/sessionView.ts";
import { isDevelopable } from "./sessionMenu.ts";

// sessions-live FR-31: the sections of the panel's « Session » and « Détails » the person folded, remembered in the
// browser for every session, one set for the usual view and one for the full screen.

// « Ce qui est attendu » and « Action suivante » live in the centre's dock (FR-19), no longer sections; "mergeClose" is
// « Peut-on fermer la session ? » of a landing session, folded by default there (FR-158).
export const DETAIL_SECTIONS = ["landing", "landingTrail", "children", "close", "mergeClose", "recap", "trail", "agents", "usage", "settings"] as const;
export type DetailSection = (typeof DETAIL_SECTIONS)[number];

export type DetailLayout = "panel" | "fullscreen";
// 3 since the three columns (sessions-live FR-19): a set stored before held the crowded side panel's folds, so it
// gives way to the new defaults; 5 since the worker's past runs are gone: a set stored at 3 or 4 keeps its folds, the
// past runs' key dropped; 6 since the panel's « Session » tab: a set stored at 3 to 5 keeps its folds and gains the
// landing's folded « Peut-on fermer la session ? ».
const VERSION = 6;
export type FoldedSections = Record<DetailLayout, DetailSection[]> & { version: typeof VERSION };

// The usual view folds how the session ran, and a landing's close. « Écran » is a tab now (FR-76): a stored "screen"
// fold is dropped as unknown.
export const DEFAULT_FOLDED: Readonly<Record<DetailLayout, readonly DetailSection[]>> = {
  panel: ["trail", "mergeClose"],
  fullscreen: [],
};

const isSection = (value: unknown): value is DetailSection => DETAIL_SECTIONS.includes(value as DetailSection);

// What the browser's storage holds for one layout: a list of known sections, else that layout's default.
function parseList(raw: unknown, layout: DetailLayout): DetailSection[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isSection))] : [...DEFAULT_FOLDED[layout]];
}

export function parseFoldedSections(raw: unknown): FoldedSections {
  const version = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>).version : undefined;
  const o = version === VERSION || version === 5 || version === 4 || version === 3 ? (raw as Record<string, unknown>) : {};
  const panel = parseList(o.panel, "panel");
  // A set stored before the « Session » tab knew no "mergeClose": it starts folded, as in a new set.
  if (version !== VERSION && Array.isArray(o.panel) && !panel.includes("mergeClose")) panel.push("mergeClose");
  return { panel, fullscreen: parseList(o.fullscreen, "fullscreen"), version: VERSION };
}

export function toggleSection(folded: FoldedSections, layout: DetailLayout, section: DetailSection): FoldedSections {
  const list = folded[layout];
  return { ...folded, [layout]: list.includes(section) ? list.filter((s) => s !== section) : [...list, section] };
}

// sessions-live FR-83, FR-84: the panel's tabs; below 1024 px « Fil » (the centre's thread and its dock) before them.
export type PanelTab = "session" | "details" | "files" | "screen";
export type NarrowTab = "thread" | PanelTab;

// A tab stored before the thread moved to the centre ("conversation") reads « Session ».
export const parsePanelTab = (raw: unknown): PanelTab => (raw === "details" || raw === "files" || raw === "screen" ? raw : "session");

// A launch the export has not seen yet has « Détails » alone (FR-80); « Fichiers » is left out outside selo (FR-30);
// « Écran » comes last, only for a session that has a screen (FR-76).
export function panelTabsOf(session: { isOutsideSelo: boolean; isLaunch: boolean; hasScreen: boolean }): PanelTab[] {
  const tabs: PanelTab[] = session.isLaunch ? ["details"] : session.isOutsideSelo ? ["session", "details"] : ["session", "details", "files"];
  return session.hasScreen ? [...tabs, "screen"] : tabs;
}

// The tab that shows: the one chosen when the session has it, else its first.
export function shownPanelTab(tabs: readonly PanelTab[], chosen: PanelTab): PanelTab {
  return tabs.includes(chosen) ? chosen : (tabs[0] ?? "details");
}

// sessions-live FR-19: what the centre's dock leads with: what the session waits on, else a landing's end (FR-144),
// else « Action suivante » (FR-21), else « Répondre » alone.
export type DockKind = "awaited" | "mergeDone" | "next" | "reply";
export function dockKindOf(s: Pick<Session, "isLanding" | "state">, has: { isAwaited: boolean; hasNext: boolean }): DockKind {
  if (has.isAwaited) return "awaited";
  // FR-144: after « Job done » or « Tour terminé », never a stopped or failed train.
  if (s.isLanding && (s.state === "job-done" || s.state === "turn-ended")) return "mergeDone";
  return has.hasNext ? "next" : "reply";
}

// sessions-live FR-19: whether what the session waits on ends the thread's last message, Markdown's marks and the line
// breaks aside: the dock then leaves a commit's body to the thread.
const bare = (text: string) => text.replace(/[*_`~#>\\]/g, "").replace(/\s+/g, " ").trim();
export function isEndOfThread(awaited: string, messages: readonly Pick<ConversationMessage, "role" | "parts">[]): boolean {
  const last = messages[messages.length - 1];
  if (last?.role !== "claude" || bare(awaited) === "") return false;
  const text = last.parts.map((part) => (part.kind === "text" ? part.text : "")).join("\n").trim();
  if (bare(text).endsWith(bare(awaited))) return true;
  // The export keeps the first 200 characters of a question, the message's last line.
  return awaited.length >= 200 && bare(text.slice(text.lastIndexOf("\n") + 1)).startsWith(bare(awaited));
}

// sessions-live FR-19: a question whole, though the export cuts it at 200 characters: the line the thread ends on.
export function wholeQuestion(question: string, messages: Parameters<typeof isEndOfThread>[1]): string {
  if (question.length < 200 || !isEndOfThread(question, messages)) return question;
  const parts = messages[messages.length - 1]?.parts ?? [];
  const text = parts.map((part) => (part.kind === "text" ? part.text : "")).join("\n").trim();
  const line = text.slice(text.lastIndexOf("\n") + 1).trim();
  return line.length > question.length ? line : question;
}

// sessions-live FR-19: what the session waits on now, so that a folded dock unfolds once a new wait arrives; "" while
// it waits on nobody.
export function waitKeyOf(s: Session): string {
  return isTodo(s) ? [s.runId, s.state, s.attention?.kind ?? "", ...s.waits.map((w) => w.stamp)].join("|") : "";
}

// sessions-live FR-19, FR-88: the actions of an open session's first line, the others in « Plus d'actions », in groups a
// separator splits; on a phone « Archiver » (or « Désarchiver ») goes into the menu's first group.
export type LineAction = "stop" | "resume" | "archive" | "unarchive";
export type MoreAction = "develop" | "open" | "rename" | "pin" | "archive" | "unarchive" | "reportBug" | "feedback" | "orchestrate" | "codeReview" | "guidedReview" | "addSubSession" | "copyId" | "copyResume" | "showScreen" | "stop" | "clearNote" | "stopArchive";

export function detailActionsOf(
  s: Pick<Session, "state" | "canStop" | "canArchive" | "isArchived" | "isClosed" | "isStopped" | "origin" | "note" | "hasScreen" | "researchQuestion" | "guidedLaunch"> & { isLaunch: boolean },
  can: { resume: boolean; review: boolean; feedback: boolean; orchestrate: boolean; addSubSession: boolean; pin: boolean; isPhone: boolean },
): { line: LineAction[]; more: MoreAction[][] } {
  // sessions-live FR-80: a launch the export has not seen yet is only stopped.
  if (s.isLaunch) return { line: s.canStop ? ["stop"] : [], more: [] };
  // FR-64: « Arrêter » in the line while the session runs; once its turn or its job ended, or beside « Reprendre », in
  // the menu.
  const isStopInLine = !can.resume && s.state !== "turn-ended" && s.state !== "job-done";
  const shelf: ("archive" | "unarchive")[] = s.canArchive ? ["archive"] : s.isArchived ? ["unarchive"] : [];
  const line: LineAction[] = [...(s.canStop && isStopInLine ? ["stop" as const] : []), ...(can.resume ? ["resume" as const] : []), ...(can.isPhone ? [] : shelf)];
  const more: MoreAction[][] = [
    // FR-231: « Lancer un dev » first, on a research answered and not sent yet.
    isDevelopable(s) ? ["develop"] : [],
    ["open", "rename", ...(can.pin ? ["pin" as const] : []), ...(can.isPhone ? shelf : [])],
    [...(can.feedback ? ["reportBug" as const, "feedback" as const] : []), ...(can.orchestrate ? ["orchestrate" as const] : []), ...(can.review ? ["codeReview" as const] : []), ...(s.guidedLaunch !== null ? ["guidedReview" as const] : []), ...(can.addSubSession ? ["addSubSession" as const] : [])],
    ["copyId", "copyResume", ...(s.hasScreen ? ["showScreen" as const] : []), ...(s.canStop && !isStopInLine ? ["stop" as const] : [])],
    [...(s.note ? ["clearNote" as const] : []), ...(s.origin === "cli" && !s.isClosed && !s.isStopped && s.canArchive ? ["stopArchive" as const] : [])],
  ];
  return { line, more: more.filter((group) => group.length > 0) };
}
