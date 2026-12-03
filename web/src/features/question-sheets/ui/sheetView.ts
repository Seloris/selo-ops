import type { components } from "../../../api/schema.d.ts";
import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import { replyErrorText } from "../../sessions/ui/reply.ts";

export type QuestionSheet = components["schemas"]["QuestionSheet"];
export type SheetPoint = components["schemas"]["SheetPoint"];
export type SheetSummary = components["schemas"]["QuestionSheetSummary"];
export type SheetDiscussion = components["schemas"]["SheetDiscussion"];

// sessions-live FR-170: « À traiter », « En discussion », « Traités », in that order.
export type PointGroup = "open" | "discussed" | "treated";

export const isTreated = (p: Pick<SheetPoint, "status">) => p.status === "validated" || p.status === "answered";

export const groupOf = (p: Pick<SheetPoint, "status">): PointGroup => (p.status === "discussed" ? "discussed" : isTreated(p) ? "treated" : "open");

const GROUPS: PointGroup[] = ["open", "discussed", "treated"];

// The groups that hold a point, each with its points in the sheet's order.
export const groupsOf = (points: SheetPoint[]): { group: PointGroup; points: SheetPoint[] }[] =>
  GROUPS.map((group) => ({ group, points: points.filter((p) => groupOf(p) === group) })).filter((g) => g.points.length > 0);

// sessions-live FR-170: the point open when the sheet opens, and the next one once a point is treated: the first
// « À traiter » the session has not withdrawn, `except` left out.
// `question-sheet` BR-06: the person's text to save, only when typed here and not the point's own (saved elsewhere included).
export const unsavedText = (draft: string | null, saved: string): string | null => (draft !== null && draft !== saved ? draft : null);

export const firstOpenOf = (points: SheetPoint[], except?: string): string | null => points.find((p) => groupOf(p) === "open" && !p.isWithdrawn && p.number !== except)?.number ?? null;

// sessions-live FR-167: the bar's two parts, treated then in discussion, in percent of the points not withdrawn.
export function barOf(points: SheetPoint[]): { treated: number; discussed: number } {
  const shown = points.filter((p) => !p.isWithdrawn);
  if (shown.length === 0) return { treated: 0, discussed: 0 };
  const share = (group: PointGroup) => (shown.filter((p) => groupOf(p) === group).length / shown.length) * 100;
  return { treated: share("treated"), discussed: share("discussed") };
}

// sessions-live FR-173, `question-sheet` BR-08, BR-09: « Part maintenant », the treated points not sent yet or changed
// since, a withdrawn one included (the API's own default); « Déjà envoyés », sent or queued; « Reste ouvert ».
export function picksOf(points: SheetPoint[]): { now: SheetPoint[]; sent: SheetPoint[]; open: SheetPoint[] } {
  const treated = points.filter(isTreated);
  return {
    now: treated.filter((p) => p.send === null || p.send.state === "changed"),
    sent: treated.filter((p) => p.send !== null && p.send.state !== "changed"),
    open: points.filter((p) => !isTreated(p) && !p.isWithdrawn),
  };
}

// sessions-live FR-174: what « Clore la fiche ? » names; nothing left, the sheet closes at once.
export function leftOf(sheet: Pick<QuestionSheet, "points" | "discussions">): { unsent: number; open: number; discussions: number } {
  const { now, open } = picksOf(sheet.points);
  return { unsent: now.length, open: open.length, discussions: sheet.discussions.filter((d) => d.state !== "ended").length };
}

export const isAllDone = (sheet: Pick<QuestionSheet, "points" | "discussions">) => {
  const left = leftOf(sheet);
  return left.unsent === 0 && left.open === 0;
};

// sessions-live FR-166: the entry's button, as the sheet stands: « Questions à plat » asks for one (and shows it); a sheet
// asked for or unreadable shows under that name; « Fiche {traités}/{points} » while open (`long`: in a menu); « Fiche close ».
export function entryOf(summary: Pick<SheetSummary, "state" | "treatedCount" | "pointCount"> | undefined): { action: "ask" | "show"; label: string; long: string } {
  if (summary === undefined) return { action: "ask", label: t("questionSheets.entry.ask"), long: t("questionSheets.entry.ask") };
  if (summary.state === "open") {
    const counts = { done: summary.treatedCount, total: summary.pointCount };
    return { action: "show", label: t("questionSheets.entry.open", counts), long: t("questionSheets.entry.openLong", counts) };
  }
  const label = t(summary.state === "closed" ? "questionSheets.entry.closed" : "questionSheets.entry.ask");
  return { action: "show", label, long: label };
}

// sessions-live FR-170: the state of the discussion a point is in, null outside one or once it ended.
export function discussionStateOf(sheet: Pick<QuestionSheet, "discussions">, p: Pick<SheetPoint, "discussionId">): Exclude<SheetDiscussion["state"], "ended"> | null {
  const state = sheet.discussions.find((d) => d.id === p.discussionId)?.state;
  return state === undefined || state === "ended" ? null : state;
}

const STATUS: Record<SheetPoint["status"], MessageKey> = {
  open: "questionSheets.status.open",
  validated: "questionSheets.status.validated",
  answered: "questionSheets.status.answered",
  discussed: "questionSheets.status.discussed",
};

export const statusText = (p: Pick<SheetPoint, "status">) => t(STATUS[p.status]);

// The person's answer as « Ta réponse » shows it: « D'accord », with the note typed beside it.
export const answerText = (p: Pick<SheetPoint, "isAgreed" | "text">) => (p.isAgreed ? (p.text === "" ? t("questionSheets.point.agreed") : t("questionSheets.point.agreedNote", { note: p.text })) : p.text);

// sessions-live FR-167 « Copier le récap »: the sheet as text, each point with its status and the person's answer.
export function recapOf(sheet: Pick<QuestionSheet, "points" | "treatedCount" | "pointCount">, title: string): string {
  const lines = sheet.points.map((p) => {
    const head = `${p.number} · ${p.title}${p.source === null ? "" : ` (${p.source.name})`} : ${statusText(p)}${p.isWithdrawn ? ` ${t("questionSheets.recap.withdrawn")}` : ""}`;
    const answer = answerText(p);
    return answer === "" ? head : `${head}\n  ${answer.replaceAll("\n", "\n  ")}`;
  });
  return [t("questionSheets.recap.title", { title }), t("questionSheets.progress.treated", { done: sheet.treatedCount, total: sheet.pointCount }), ...lines].join("\n\n");
}

const ERRORS: Record<string, MessageKey> = {
  sheet_request_pending: "questionSheets.error.requestPending",
  sheet_busy: "questionSheets.error.busy",
  sheet_unavailable: "questionSheets.error.unavailable",
  sheet_no_sub_sessions: "questionSheets.error.noSubSessions",
  session_archived: "questionSheets.error.archived",
  sheet_closed: "questionSheets.error.closed",
  sheet_not_closed: "questionSheets.error.notClosed",
  sheet_not_ready: "questionSheets.error.notReady",
  sheet_no_proposal: "questionSheets.error.noProposal",
  sheet_nothing_to_send: "questionSheets.error.nothingToSend",
  sheet_point_not_treated: "questionSheets.error.notTreated",
  sheet_message_too_long: "questionSheets.error.tooLong",
  discussion_ended: "questionSheets.error.discussionEnded",
  discussion_is_main: "questionSheets.error.discussionIsMain",
  sheet_point_elsewhere: "questionSheets.error.pointElsewhere",
  conclusion_settled: "questionSheets.error.conclusionSettled",
  sheet_text_present: "questionSheets.error.textPresent",
  session_outside_project: "questionSheets.error.outsideProject",
  quota_near: "questionSheets.error.quotaNear",
};

// Why an action on the sheet was refused, in its own words, else as a reply's (sessions-live FR-72).
export const sheetErrorText = (code: string | null, detail: string) => {
  const key = ERRORS[code ?? ""];
  return key === undefined ? replyErrorText(code, detail) : t(key);
};
