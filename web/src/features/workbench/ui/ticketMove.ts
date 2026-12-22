import type { components } from "../../../api/schema.d.ts";
import { isHeld, isOrchestrated, isQueued, isStalled, type Card, type Ticket, type TicketStatus } from "./board.ts";
import { isInTestQueue } from "./workbenchView.ts";
import { passageOf, stepsOf, type Step } from "./ticketSteps.ts";

// `workbench` FR-44, FR-48, FR-74, `sessions-live` FR-214, `ticket` BR-29, BR-30, `session` BR-92: what a move does to a ticket's session,
// and a ticket's status as a session shows it. Pure: no React. The api decides; this mirrors it to ask first.

export type TicketGap = components["schemas"]["TicketGap"];
export type MoveAction = NonNullable<components["schemas"]["TicketMove"]["action"]>;
// « Ouvrir la session » acts on nothing: it opens the session in Sessions live; « Envoyer la correction » sends its text.
export type MoveOption = "launch" | "deliver" | "stop" | "open" | "correct";
export type MoveReason = "launch" | "deliver" | "stop" | "attached" | "step" | "correct" | "queued" | "queuedTest" | "landed" | "refused";
export type MovePlan = { kind: "now" } | { kind: "ask"; reason: MoveReason; options: MoveOption[] };

const BACK: ReadonlySet<TicketStatus> = new Set(["new", "accepted", "archived"]);
const isStart = (status: TicketStatus) => status === "framing" || status === "building";

// BR-29: a ticket a session is attached to reads its session's step (`session` BR-91), « Review » while its work waits.
const isAttached = (status: TicketStatus) => isStart(status) || status === "review";

// Null: nothing to do (the same column, a work of its own). « now »: the move goes at once; « ask »: the question, its
// options in order, the first primary, none when the move is refused.
export function movePlanOf(card: Pick<Card, "status" | "ticket"> & Partial<Pick<Card, "entry">>, target: TicketStatus): MovePlan | null {
  const ticket = card.ticket;
  if (ticket === null || target === card.status) return null;
  const open: MoveOption[] = ticket.sessionId === null ? [] : ["open"];
  if (target === "review") return { kind: "ask", reason: "step", options: isAttached(card.status) ? open : [] };
  if (isAttached(card.status)) {
    // Its hand-off cleared, a work queued would land with no ticket to follow it: its queue entry goes first.
    if (BACK.has(target)) return card.status === "review" ? { kind: "ask", reason: isInTestQueue(card.entry ?? {}) ? "queuedTest" : "queued", options: open } : { kind: "ask", reason: "stop", options: ["stop"] };
    if (target === "done") return { kind: "ask", reason: "attached", options: [...open, "deliver"] };
    // `session` BR-92: from « Review » back to « Construction », a correction its session takes as a reply; an
    // orchestrator's ticket takes none (its children come and go).
    if (card.status === "review" && target === "building" && ticket.sessionId !== null && !isOrchestrated(ticket)) return { kind: "ask", reason: "correct", options: ["correct"] };
    if (isStart(target)) return { kind: "ask", reason: "step", options: open };
    return { kind: "ask", reason: "refused", options: open };
  }
  if (ticket.landed !== null && target !== "archived") return { kind: "ask", reason: "landed", options: [] };
  if (BACK.has(target)) return { kind: "now" };
  return isStart(target) ? { kind: "ask", reason: "launch", options: ["launch"] } : { kind: "ask", reason: "deliver", options: ["deliver"] };
}

// `session` BR-92: a correction's text, 2000 characters at most, sent as typed.
export const CORRECTION_MAX = 2000;

// BR-29: the action an option sends with the move; « Ouvrir la session » sends none.
export const actionOf = (option: MoveOption): MoveAction | null => (option === "open" ? null : option);

// FR-42: « Livré sans merge », marked delivered with no landing commit.
export const isDeliveredWithoutMerge = (ticket: Pick<Ticket, "status" | "landed" | "deliveredAt">) => ticket.status === "done" && ticket.landed === null && (ticket.deliveredAt ?? null) !== null;

// FR-214: the board's status of a session's ticket, « Bloqué » while it stalls, « En attente » while its launch is held, a dev agent's hold in amber.
export type TicketChip = { label: TicketStatus | "queued" | "stalled" | "deliveredWithoutMerge"; tone: "neutral" | "failed" | "warn" };
export function ticketChipOf(ticket: Ticket): TicketChip {
  const card = { status: ticket.status, ticket };
  if (isQueued(card)) return { label: "queued", tone: "neutral" };
  if (isHeld(card)) return { label: ticket.status, tone: "warn" };
  if (isStalled(card)) return { label: "stalled", tone: "failed" };
  return { label: isDeliveredWithoutMerge(ticket) ? "deliveredWithoutMerge" : ticket.status, tone: "neutral" };
}

// `sessions-live` FR-215: the step a session's own ticket reads in its header, « Bloqué » or « Livré sans merge » in its
// place, amber while a review (FR-76) or a hold waits on the person; null for a ticket with no steps (FR-48) or « En attente » (FR-214).
export interface SessionStep {
  label: Step | "stalled" | "deliveredWithoutMerge";
  passage: number | null;
  tone: "working" | "warn" | "failed" | "done";
}
export function sessionStepOf(ticket: Ticket): SessionStep | null {
  const now = stepsOf(ticket)?.find((s) => s.state === "now");
  if (now === undefined) return null;
  const chip = ticketChipOf(ticket);
  if (chip.label === "queued") return null;
  if (chip.label === "stalled") return { label: "stalled", passage: null, tone: "failed" };
  if (chip.label === "deliveredWithoutMerge") return { label: "deliveredWithoutMerge", passage: null, tone: "done" };
  return { label: now.step, passage: passageOf(ticket), tone: now.isAwaited || chip.tone === "warn" ? "warn" : now.step === "done" ? "done" : "working" };
}

// FR-74: one line per gap, a ticket having several (a session waiting, another one).
export const gapKey = (gap: Pick<TicketGap, "ticketId" | "kind" | "sessionId">) => `${String(gap.ticketId)}:${gap.kind}:${gap.sessionId ?? ""}`;
