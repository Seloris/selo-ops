import { describe, expect, it } from "vitest";
import type { Ticket } from "./board.ts";
import { ticketPillOf } from "./ticketPill.ts";

const pill = (overrides: Partial<Ticket>) => {
  const ticket = { id: 42, type: "dev", title: "Filter", status: "accepted", handedAt: null, sessionId: null, landed: null, stall: null, deliveredAt: null, passage: 1, review: null, isHeld: false, ...overrides } as Ticket;
  const { status, color } = ticketPillOf(ticket);
  return [status, color];
};
const running = { status: "building", handedAt: "2026-12-17T08:00:00.000Z", sessionId: "s-1" } as const;
const review = (kind: "plan" | "code") => ({ kind, reason: null }) as unknown as Ticket["review"];

describe("ticketPillOf (sessions-live FR-181)", () => {
  it("names the ticket", () => {
    expect(ticketPillOf({ id: 42, type: "bug", title: "Filter", status: "new", stall: null } as Ticket)).toMatchObject({ id: 42, type: "bug", title: "Filter", status: "À trier" });
  });

  it("is neutral before its launch and while it waits behind another session", () => {
    expect(pill({ status: "new" })).toEqual(["À trier", undefined]);
    expect(pill({})).toEqual(["À lancer", undefined]);
    expect(pill({ ...running, stall: "queued" })).toEqual(["En attente", undefined]);
  });

  it("reads the step of a work in progress, with its passage", () => {
    expect(pill({ ...running, status: "framing" })).toEqual(["Cadrage", "var(--working)"]);
    expect(pill(running)).toEqual(["Construction", "var(--working)"]);
    expect(pill({ ...running, status: "review", passage: 2 })).toEqual(["Review · 2e passage", "var(--working)"]);
  });

  it("turns amber and says so while a review waits, amber on its step while an agent waits", () => {
    expect(pill({ ...running, status: "review", review: review("code") })).toEqual(["Review attendue", "var(--warn)"]);
    expect(pill({ ...running, status: "framing", review: review("plan") })).toEqual(["Plan à relire", "var(--warn)"]);
    expect(pill({ ...running, stall: "agent_question" })).toEqual(["Construction", "var(--warn)"]);
  });

  it("reads « Bloqué » while it stalls, a review waiting or not", () => {
    expect(pill({ ...running, stall: "session_ended", review: review("code") })).toEqual(["Bloqué", "var(--land-failed)"]);
  });

  it("is green once merged or delivered, launched from here or not", () => {
    expect(pill({ ...running, status: "done" })).toEqual(["Mergé", "var(--done)"]);
    expect(pill({ status: "done", landed: {} as Ticket["landed"] })).toEqual(["Mergé", "var(--done)"]);
    expect(pill({ status: "done", deliveredAt: "2026-12-17T08:00:00.000Z" })).toEqual(["Livré sans merge", "var(--done)"]);
  });

  it("is grey once archived, whatever it was", () => {
    expect(pill({ ...running, status: "archived" })).toEqual(["Archivé", "var(--text-muted)"]);
  });
});
