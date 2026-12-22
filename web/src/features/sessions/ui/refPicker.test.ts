import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import type { Ticket } from "../../workbench/ui/board.ts";
import { markedParts, matchingSessions, matchingTickets, pickableSessions, pickableTickets } from "./refPicker.ts";

const session = (id: string, overrides: Partial<Session> = {}) =>
  ({ id, projectId: "ops", title: id, branch: null, flow: "free", isClosed: false, isArchived: false, updatedAt: "2026-12-22T10:00:00.000Z", ...overrides }) as Session;
const at = (hour: string) => ({ updatedAt: `2026-12-22T${hour}:00:00.000Z` });

describe("pickableSessions (sessions-live FR-251)", () => {
  it("gives the session's project first, then the others, the last active first", () => {
    const list = [session("a", at("08")), session("b", { projectId: "ledger", ...at("12") }), session("c", at("11")), session("d", { projectId: "atlas", ...at("13") })];
    expect(pickableSessions(list, session("me")).map((s) => s.id)).toEqual(["c", "a", "d", "b"]);
  });

  it("leaves out the session itself, the closed, the archived and a launch not seen yet, an agent and a sub-session kept", () => {
    const list = [session("me"), session("closed", { isClosed: true }), session("archived", { isArchived: true }), session("launch", { flow: "launch" }), session("agent", { isDevAgent: true }), session("sub", { parentId: "me" })];
    expect(pickableSessions(list, session("me")).map((s) => s.id)).toEqual(["agent", "sub"]);
  });
});

describe("matchingSessions", () => {
  const list = [session("a", { title: "Relire l’en-tête", branch: "session-header" }), session("b", { title: "Facture de mars", projectId: "ledger" })];
  const found = (query: string) => matchingSessions(list, query, (id) => (id === "ledger" ? "Ledger API" : "selo-ops")).map((s) => s.id);

  it("keeps all of them with nothing typed", () => {
    expect(found("")).toEqual(["a", "b"]);
    expect(found("  ")).toEqual(["a", "b"]);
  });

  it("finds every word in the title, the project or the branch, accents and case aside", () => {
    expect(found("EN-TETE")).toEqual(["a"]);
    expect(found("mars fact")).toEqual(["b"]);
    expect(found("ledger mars")).toEqual(["b"]);
    expect(found("header")).toEqual(["a"]);
    expect(found("facture avril")).toEqual([]);
  });

  it("never finds a word across two of them", () => {
    expect(found("marsledger")).toEqual([]);
  });
});

const ticket = (id: number, status: Ticket["status"] = "accepted", title = `T${id}`) => ({ id, status, title, type: "dev", stall: null }) as Ticket;

describe("pickableTickets (sessions-live FR-252)", () => {
  it("gives the highest number first, those merged last, none archived", () => {
    const list = [ticket(3), ticket(40, "done"), ticket(12, "new"), ticket(41, "done"), ticket(99, "archived")];
    expect(pickableTickets(list).map((t) => t.id)).toEqual([12, 3, 41, 40]);
  });
});

describe("matchingTickets", () => {
  const list = [ticket(304, "new", "Références en pastilles"), ticket(30, "new", "Dictée"), ticket(130, "new", "Export 304")];
  const found = (query: string) => matchingTickets(list, query).map((t) => t.id);

  it("finds the start of the number, or every word of the title", () => {
    expect(found("")).toEqual([304, 30, 130]);
    expect(found("30")).toEqual([304, 30, 130]);
    expect(found("304")).toEqual([304, 130]);
    expect(found("pastilles reference")).toEqual([304]);
    expect(found("zzz")).toEqual([]);
  });
});

describe("markedParts", () => {
  const marked = (text: string, query: string) => markedParts(text, query).map((p) => (p.isMarked ? `[${p.text}]` : p.text)).join("");

  it("marks each word found, accents and case aside, the text unchanged", () => {
    expect(marked("Corriger le compteur", "COMPT")).toBe("Corriger le [compt]eur");
    expect(marked("Référence de référence", "refe")).toBe("[Réfé]rence de [réfé]rence");
    expect(marked("Un émoji 😀 ici", "ici un")).toBe("[Un] émoji 😀 [ici]");
  });

  it("marks nothing without a query", () => {
    expect(marked("Corriger", " ")).toBe("Corriger");
  });
});
