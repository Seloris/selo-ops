import type { Ticket, TicketStatus } from "./board.ts";

// `session` BR-91, BR-92, `workbench` FR-42, FR-48, `sessions-live` FR-215: a work's four steps as the api computed them
// on its ticket, the same on the card, the detail and its session in Sessions live. Pure: no React.

export type Step = "framing" | "building" | "review" | "done";
export const STEPS: readonly Step[] = ["framing", "building", "review", "done"];
// `past`: done, `now`: the current one, `next`: still to come.
export type StepState = "past" | "now" | "next";
export interface StepItem {
  step: Step;
  state: StepState;
  // « Construction · {n}e passage », once back from « Review » (BR-92), null otherwise.
  passage: number | null;
  // FR-76: the current step while a review waits on the person, in amber.
  isAwaited: boolean;
}

// `workbench` FR-76, `session` BR-93, `project` BR-20: a review waiting on the person: « Plan à relire » for a plan's (its
// work in « Cadrage »), else « Review attendue », a held entry's included (its review unreadable too); null while none waits.
export type ReviewWait = "plan" | "review";
export function reviewWaitOf(ticket: Pick<Ticket, "review" | "isHeld">): ReviewWait | null {
  if (ticket.review !== null && ticket.review.kind !== "none") return ticket.review.kind === "plan" ? "plan" : "review";
  return ticket.isHeld ? "review" : null;
}

const isStep = (status: TicketStatus): status is Step => (STEPS as readonly string[]).includes(status);

// BR-92: the passage a ticket reads, from its first return from « Review » until it is merged; null on its first one.
export function passageOf(ticket: Pick<Ticket, "status" | "passage">): number | null {
  return ticket.passage > 1 && (ticket.status === "building" || ticket.status === "review") ? ticket.passage : null;
}

// FR-48: none for an idea or a ticket never launched (« À trier », « À lancer », « Archivé », marked « Mergé » by hand
// before any launch).
export function stepsOf(ticket: Pick<Ticket, "type" | "status" | "passage" | "handedAt" | "sessionId" | "review" | "isHeld">): StepItem[] | null {
  const status = ticket.status;
  if (ticket.type === "idea" || !isStep(status) || (ticket.handedAt === null && ticket.sessionId === null)) return null;
  const now = STEPS.indexOf(status);
  const passage = passageOf(ticket);
  const isAwaited = reviewWaitOf(ticket) !== null;
  return STEPS.map((step, index) => ({
    step,
    state: index < now ? "past" : index === now ? "now" : "next",
    passage: step === "building" ? passage : null,
    isAwaited: index === now && isAwaited,
  }));
}
