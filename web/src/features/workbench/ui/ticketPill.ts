import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { Ticket } from "./board.ts";
import { sessionStepOf, ticketChipOf, type SessionStep, type TicketChip } from "./ticketMove.ts";
import { reviewWaitOf } from "./ticketSteps.ts";
import { statusColor } from "./workbenchView.ts";

// `sessions-live` FR-181, FR-214, FR-215: a ticket's status in words and colour, as its pill, its chip and its step show it.
// Pure: no React.

export const CHIP_COLOR = { neutral: undefined, failed: statusColor("failed"), warn: "var(--warn)" } as const;
export const STEP_COLOR = { working: "var(--working)", warn: "var(--warn)", failed: statusColor("failed"), done: "var(--done)" } as const;

export const chipText = (label: TicketChip["label"]) =>
  label === "stalled" ? t("workbench.ticket.stalled") : label === "queued" ? t("workbench.ticket.held.queued") : label === "deliveredWithoutMerge" ? t("workbench.ticket.deliveredWithoutMerge") : t(`workbench.ticket.status.${label}` as MessageKey);

// `buildingLabel` as TicketSteps'.
export function stepText(step: SessionStep, buildingLabel?: string): string {
  const label = step.label === "building" && buildingLabel !== undefined ? buildingLabel : chipText(step.label);
  return step.passage === null ? label : t("workbench.ticket.stepPassage", { step: label, n: step.passage });
}

// A ticket as a reference's pill shows it; no `color`: neutral.
export interface TicketPill extends Pick<Ticket, "id" | "type" | "title"> {
  status: string;
  color: string | undefined;
}

export function ticketPillOf(ticket: Ticket): TicketPill {
  const { id, type, title } = ticket;
  const chip = ticketChipOf(ticket);
  if (ticket.status === "archived") return { id, type, title, status: chipText("archived"), color: "var(--text-muted)" };
  // Green whatever its session: one merged with none reads as merged, never as archived.
  if (ticket.status === "done") return { id, type, title, status: chipText(chip.label), color: STEP_COLOR.done };
  const step = sessionStepOf(ticket);
  if (step === null) return { id, type, title, status: chipText(chip.label), color: CHIP_COLOR[chip.tone] };
  const wait = step.tone === "warn" ? reviewWaitOf(ticket) : null;
  return { id, type, title, status: wait === null ? stepText(step) : t(wait === "plan" ? "workbench.ticket.planToReview" : "workbench.ticket.reviewAwaited"), color: STEP_COLOR[step.tone] };
}
