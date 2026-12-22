import { describe, expect, it } from "vitest";
import type { Card, Ticket } from "./board.ts";
import { gapKey, isDeliveredWithoutMerge, movePlanOf, ticketChipOf } from "./ticketMove.ts";

const ticket = (overrides: Partial<Ticket> = {}): Ticket =>
  ({ id: 42, type: "dev", status: "accepted", isStatusManual: false, handedAt: null, sessionId: null, landed: null, stall: null, launchMode: undefined, deliveredAt: null, ...overrides }) as Ticket;
const card = (overrides: Partial<Ticket> = {}): Pick<Card, "status" | "ticket"> => {
  const t = ticket(overrides);
  return { status: t.status, ticket: t };
};
const running = { status: "building" as const, handedAt: "2026-12-17T08:00:00.000Z", sessionId: "s-1" };

describe("movePlanOf (workbench FR-44, FR-48, `ticket` BR-29)", () => {
  it("does nothing for the column the ticket is in, nor for a work of its own", () => {
    expect(movePlanOf(card(), "accepted")).toBeNull();
    expect(movePlanOf({ status: "review", ticket: null }, "accepted")).toBeNull();
  });

  it("moves at once between « À trier », « À lancer » and « Archivé » a ticket no session is attached to", () => {
    expect(movePlanOf(card({ status: "new" }), "accepted")).toEqual({ kind: "now" });
    expect(movePlanOf(card(), "archived")).toEqual({ kind: "now" });
    expect(movePlanOf(card({ status: "archived" }), "new")).toEqual({ kind: "now" });
  });

  it("asks first to launch it or to mark it delivered", () => {
    expect(movePlanOf(card(), "framing")).toEqual({ kind: "ask", reason: "launch", options: ["launch"] });
    expect(movePlanOf(card(), "building")).toEqual({ kind: "ask", reason: "launch", options: ["launch"] });
    expect(movePlanOf(card({ status: "new" }), "done")).toEqual({ kind: "ask", reason: "deliver", options: ["deliver"] });
  });

  it("stops the session of an attached ticket before it goes back, archived included", () => {
    expect(movePlanOf(card(running), "accepted")).toEqual({ kind: "ask", reason: "stop", options: ["stop"] });
    expect(movePlanOf(card(running), "new")).toEqual({ kind: "ask", reason: "stop", options: ["stop"] });
    expect(movePlanOf(card(running), "archived")).toEqual({ kind: "ask", reason: "stop", options: ["stop"] });
    expect(movePlanOf(card({ ...running, status: "framing" }), "accepted")).toEqual({ kind: "ask", reason: "stop", options: ["stop"] });
  });

  it("refuses to put back a ticket whose work waits in the merge queue, its session a click away", () => {
    expect(movePlanOf(card({ ...running, status: "review" }), "archived")).toEqual({ kind: "ask", reason: "queued", options: ["open"] });
    expect(movePlanOf(card({ ...running, status: "review" }), "accepted")).toEqual({ kind: "ask", reason: "queued", options: ["open"] });
  });

  it("opens the session first, or stops it and marks the ticket delivered, for « Mergé »", () => {
    expect(movePlanOf(card(running), "done")).toEqual({ kind: "ask", reason: "attached", options: ["open", "deliver"] });
    expect(movePlanOf(card({ ...running, sessionId: null }), "done")).toEqual({ kind: "ask", reason: "attached", options: ["deliver"] });
  });

  it("refuses « Review », which its session's step decides, its session a click away", () => {
    expect(movePlanOf(card(running), "review")).toEqual({ kind: "ask", reason: "step", options: ["open"] });
    expect(movePlanOf(card(), "review")).toEqual({ kind: "ask", reason: "step", options: [] });
  });

  it("refuses to move an attached ticket between « Cadrage » and « Construction »: its session's step decides", () => {
    expect(movePlanOf(card({ ...running, status: "framing" }), "building")).toEqual({ kind: "ask", reason: "step", options: ["open"] });
    expect(movePlanOf(card(running), "framing")).toEqual({ kind: "ask", reason: "step", options: ["open"] });
    expect(movePlanOf(card({ ...running, status: "review" }), "framing")).toEqual({ kind: "ask", reason: "step", options: ["open"] });
  });

  it("asks for a correction from « Review » back to « Construction » (`session` BR-92)", () => {
    expect(movePlanOf(card({ ...running, status: "review" }), "building")).toEqual({ kind: "ask", reason: "correct", options: ["correct"] });
  });

  it("takes no correction for an orchestrator's ticket, nor for one with no session", () => {
    expect(movePlanOf(card({ ...running, status: "review", launchMode: "orchestrator" }), "building")).toEqual({ kind: "ask", reason: "step", options: ["open"] });
    expect(movePlanOf(card({ ...running, status: "review", sessionId: null }), "building")).toEqual({ kind: "ask", reason: "step", options: [] });
  });

  it("lets a landed ticket go to « Archivé » alone", () => {
    const landed = { status: "done" as const, landed: { sha: "abc1234", at: "2026-12-17T08:00:00.000Z" } };
    expect(movePlanOf(card(landed), "archived")).toEqual({ kind: "now" });
    expect(movePlanOf(card(landed), "accepted")).toEqual({ kind: "ask", reason: "landed", options: [] });
  });

  it("reopens at once a ticket delivered without a merge", () => {
    expect(movePlanOf(card({ status: "done", deliveredAt: "2026-12-17T08:00:00.000Z" }), "accepted")).toEqual({ kind: "now" });
  });
});

describe("isDeliveredWithoutMerge (workbench FR-42)", () => {
  it("holds for a ticket marked delivered with no landing commit", () => {
    expect(isDeliveredWithoutMerge(ticket({ status: "done", deliveredAt: "2026-12-17T08:00:00.000Z" }))).toBe(true);
    expect(isDeliveredWithoutMerge(ticket({ status: "done", deliveredAt: "2026-12-17T08:00:00.000Z", landed: { sha: "a", at: "2026-12-17T08:00:00.000Z" } }))).toBe(false);
    expect(isDeliveredWithoutMerge(ticket({ status: "done" }))).toBe(false);
    expect(isDeliveredWithoutMerge(ticket({ status: "archived", deliveredAt: "2026-12-17T08:00:00.000Z" }))).toBe(false);
  });
});

describe("ticketChipOf (sessions-live FR-214)", () => {
  it("reads the board's status, « Bloqué » while it stalls, « En attente » while its launch is held, the hold of a dev agent in amber", () => {
    expect(ticketChipOf(ticket(running))).toEqual({ label: "building", tone: "neutral" });
    expect(ticketChipOf(ticket({ ...running, stall: "session_ended" }))).toEqual({ label: "stalled", tone: "failed" });
    expect(ticketChipOf(ticket({ ...running, stall: "agent_question" }))).toEqual({ label: "building", tone: "warn" });
    expect(ticketChipOf(ticket({ ...running, stall: "queued" }))).toEqual({ label: "queued", tone: "neutral" });
    expect(ticketChipOf(ticket({ status: "done", deliveredAt: "2026-12-17T08:00:00.000Z" }))).toEqual({ label: "deliveredWithoutMerge", tone: "neutral" });
  });
});

describe("gapKey (workbench FR-74)", () => {
  it("tells apart the gaps of one ticket", () => {
    const keys = [gapKey({ ticketId: 1, kind: "attach", sessionId: "a" }), gapKey({ ticketId: 1, kind: "attach", sessionId: "b" }), gapKey({ ticketId: 1, kind: "stalled", sessionId: "a" })];
    expect(new Set(keys).size).toBe(3);
  });
});
