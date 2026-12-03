import { t } from "../../../shared/lib/i18n/index.ts";
import type { components } from "../../../api/schema.d.ts";
import { condenseMessages } from "../../sessions/ui/conversationText.ts";
import type { QuestionSheet, SheetDiscussion, SheetPoint } from "./sheetView.ts";

export type ThreadMessage = components["schemas"]["SheetThreadMessage"];
export type Conclusion = SheetDiscussion["conclusions"][number];

// sessions-live FR-172: a tab of the discussion column: « Fiche » (`main`, there before its first message too) or one
// opened apart, by its id.
export interface DiscussionTab {
  key: string;
  discussion: SheetDiscussion | undefined;
}

export const MAIN = "main";

// FR-172: « Fiche » first and always there, then those opened apart and not ended; a closed sheet shows every one it had.
export function tabsOf(sheet: Pick<QuestionSheet, "state" | "discussions">): DiscussionTab[] {
  const isClosed = sheet.state === "closed";
  const main = sheet.discussions.find((d) => d.isMain);
  const apart = sheet.discussions.filter((d) => !d.isMain && (isClosed || d.state !== "ended"));
  return [...(main !== undefined || !isClosed || apart.length === 0 ? [{ key: MAIN, discussion: main }] : []), ...apart.map((d) => ({ key: d.id, discussion: d }))];
}

// FR-175: one column of tabs; in full screen, one discussion takes the width, two stand side by side, three or more keep
// « Fiche » and put the others in tabs in the second column.
export function columnsOf(tabs: DiscussionTab[], isWide: boolean): DiscussionTab[][] {
  if (!isWide || tabs.length < 2) return [tabs];
  return [tabs.slice(0, 1), tabs.slice(1)];
}

// The tab a column shows: the one picked when it holds it, else its first.
export const activeOf = (column: DiscussionTab[], picked: string): DiscussionTab | undefined => column.find((tab) => tab.key === picked) ?? column[0];

// FR-172: a discussion opened apart is named by its points: « Q3 », « Q3, D14 ».
export const tabNameOf = (tab: DiscussionTab) => (tab.key === MAIN ? t("questionSheets.discussion.main") : (tab.discussion?.numbers ?? []).join(", "));

// Its head: « Discussion de la fiche », « Q3 · {titre} » for one point, else its points.
export function titleOf(tab: DiscussionTab, points: Pick<SheetPoint, "number" | "title">[]): string {
  if (tab.key === MAIN) return t("questionSheets.discussion.title");
  const numbers = tab.discussion?.numbers ?? [];
  const point = numbers.length === 1 ? points.find((p) => p.number === numbers[0]) : undefined;
  return point === undefined ? numbers.join(", ") : `${point.number} · ${point.title}`;
}

// FR-171: « Discuter » on a point: the discussion opened apart that holds it, else « Fiche ».
export const discussTargetOf = (sheet: Pick<QuestionSheet, "discussions">, number: string): string =>
  sheet.discussions.find((d) => !d.isMain && d.state !== "ended" && d.numbers.includes(number))?.id ?? MAIN;

// FR-171: « Ajouter un point »: those not withdrawn, not in the field yet, nor in a discussion opened apart.
export function addableOf(sheet: Pick<QuestionSheet, "points" | "discussions">, picked: readonly string[]): SheetPoint[] {
  const apart = new Set(sheet.discussions.filter((d) => !d.isMain && d.state !== "ended").flatMap((d) => d.numbers));
  return sheet.points.filter((p) => !p.isWithdrawn && !picked.includes(p.number) && !apart.has(p.number));
}

// FR-171: the thread as it shows, a reply left empty once its conclusion block is taken out dropped, its tool calls
// joined as the thread joins them.
export const shownMessagesOf = (messages: ThreadMessage[]): ThreadMessage[] =>
  condenseMessages(messages.filter((m) => m.role === "person" || m.parts.length > 0 || m.unreadable !== null)) as ThreadMessage[];

// FR-172: each conclusion shown, waiting or accepted, under the message that proposed it, else the last one shown before
// it (the first one shown when it is older than them all); the refused, replaced and dropped ones do not show.
export function conclusionsAt(messages: Pick<ThreadMessage, "offset">[], conclusions: Conclusion[]): Map<number, Conclusion[]> {
  const at = new Map<number, Conclusion[]>();
  const first = messages[0];
  if (first === undefined) return at;
  for (const c of conclusions) {
    if (c.state !== "waiting" && c.state !== "accepted") continue;
    const anchor = messages.reduce((found, m) => (m.offset <= c.offset ? m.offset : found), first.offset);
    at.set(anchor, [...(at.get(anchor) ?? []), c]);
  }
  return at;
}
