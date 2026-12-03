import { describe, expect, it } from "vitest";
import { answerText, barOf, discussionStateOf, entryOf, firstOpenOf, groupsOf, isAllDone, leftOf, picksOf, recapOf, sheetErrorText, unsavedText, type SheetDiscussion, type SheetPoint } from "./sheetView.ts";

const point = (number: string, patch: Partial<SheetPoint> = {}): SheetPoint => ({
  number,
  kind: number.startsWith("D") ? "decision" : "question",
  title: `Titre ${number}`,
  context: "Le fournil ouvre à 6 h 30.",
  proposal: "Retrait dès 7 h.",
  source: null,
  status: "open",
  discussionId: null,
  text: "",
  isAgreed: false,
  isNew: false,
  isWithdrawn: false,
  previous: null,
  send: null,
  ...patch,
});

const discussion = (id: string, state: SheetDiscussion["state"]): SheetDiscussion => ({ id, isMain: true, sessionId: "s", state, numbers: [], startedAt: "2026-12-03T10:00:00.000Z", endedAt: null, conclusions: [], pendingMessages: [] });

describe("groupsOf (sessions-live FR-170)", () => {
  it("puts each point in « À traiter », « En discussion » or « Traités », in that order, empty groups left out", () => {
    const points = [point("D1", { status: "validated", isAgreed: true }), point("Q1"), point("Q2", { status: "discussed", discussionId: "d" }), point("Q3", { status: "answered", text: "Non" })];
    expect(groupsOf(points).map((g) => [g.group, g.points.map((p) => p.number)])).toEqual([
      ["open", ["Q1"]],
      ["discussed", ["Q2"]],
      ["treated", ["D1", "Q3"]],
    ]);
    expect(groupsOf([point("D1")]).map((g) => g.group)).toEqual(["open"]);
  });
});

describe("firstOpenOf", () => {
  it("opens the first « À traiter » not withdrawn, the one just treated left out", () => {
    const points = [point("D1", { status: "validated" }), point("D2", { isWithdrawn: true }), point("Q1"), point("Q2")];
    expect(firstOpenOf(points)).toBe("Q1");
    expect(firstOpenOf(points, "Q1")).toBe("Q2");
    expect(firstOpenOf([point("D1", { status: "answered" })])).toBeNull();
  });
});

describe("barOf (sessions-live FR-167)", () => {
  it("gives the treated and discussed shares of the points not withdrawn", () => {
    const points = [point("D1", { status: "validated" }), point("Q1", { status: "discussed" }), point("Q2"), point("Q3"), point("Q4", { status: "answered", isWithdrawn: true })];
    expect(barOf(points)).toEqual({ treated: 25, discussed: 25 });
    expect(barOf([])).toEqual({ treated: 0, discussed: 0 });
  });
});

describe("picksOf (sessions-live FR-173)", () => {
  it("picks the treated points not sent or changed, a withdrawn one included, and lists the sent and the open ones", () => {
    const points = [
      point("D1", { status: "validated", send: { state: "sent", at: "2026-12-03T10:55:00.000Z" } }),
      point("D2", { status: "validated", send: { state: "queued", at: null } }),
      point("D3", { status: "validated" }),
      point("Q1", { status: "answered", send: { state: "changed", at: "2026-12-03T10:55:00.000Z" } }),
      point("Q2", { status: "answered", isWithdrawn: true }),
      point("Q3", { status: "discussed" }),
      point("Q4"),
      point("Q5", { isWithdrawn: true }),
    ];
    const picks = picksOf(points);
    expect(picks.now.map((p) => p.number)).toEqual(["D3", "Q1", "Q2"]);
    expect(picks.sent.map((p) => p.number)).toEqual(["D1", "D2"]);
    expect(picks.open.map((p) => p.number)).toEqual(["Q3", "Q4"]);
  });
});

describe("leftOf and isAllDone (sessions-live FR-174)", () => {
  it("counts the answers not sent, the points to treat and the discussions not ended", () => {
    const sheet = { points: [point("D1", { status: "validated" }), point("Q1"), point("Q2", { status: "discussed", discussionId: "a" })], discussions: [discussion("a", "answering"), discussion("b", "ended")] };
    expect(leftOf(sheet)).toEqual({ unsent: 1, open: 2, discussions: 1 });
    expect(isAllDone(sheet)).toBe(false);
    expect(isAllDone({ points: [point("D1", { status: "validated", send: { state: "sent", at: null } })], discussions: [] })).toBe(true);
  });
});

describe("entryOf (sessions-live FR-166)", () => {
  it("asks with no sheet, shows one asked for, open with its counts, or closed", () => {
    expect(entryOf(undefined)).toEqual({ action: "ask", label: "Questions à plat", long: "Questions à plat" });
    expect(entryOf({ state: "requested", treatedCount: 0, pointCount: 0 })).toEqual({ action: "show", label: "Questions à plat", long: "Questions à plat" });
    expect(entryOf({ state: "open", treatedCount: 4, pointCount: 8 })).toEqual({ action: "show", label: "Fiche 4/8", long: "Fiche de questions 4/8" });
    expect(entryOf({ state: "closed", treatedCount: 8, pointCount: 8 }).label).toBe("Fiche close");
  });
});

describe("discussionStateOf", () => {
  it("gives the state of the point's discussion, none once ended or outside one", () => {
    const sheet = { discussions: [discussion("a", "your-turn"), discussion("b", "ended")] };
    expect(discussionStateOf(sheet, { discussionId: "a" })).toBe("your-turn");
    expect(discussionStateOf(sheet, { discussionId: "b" })).toBeNull();
    expect(discussionStateOf(sheet, { discussionId: null })).toBeNull();
  });
});

describe("answerText and recapOf", () => {
  it("writes « D'accord » with its note, else the text", () => {
    expect(answerText({ isAgreed: true, text: "" })).toBe("D’accord");
    expect(answerText({ isAgreed: true, text: "Si la caisse suit." })).toBe("D’accord. Si la caisse suit.");
    expect(answerText({ isAgreed: false, text: "Non" })).toBe("Non");
  });

  it("gives every point with its status and answer under the sheet's title", () => {
    const sheet = {
      pointCount: 2,
      treatedCount: 1,
      points: [point("D1", { status: "validated", isAgreed: true }), point("Q1", { source: { sessionId: "c", name: "Catalogue" } }), point("Q2", { status: "answered", text: "Oui\nmais tard", isWithdrawn: true })],
    };
    expect(recapOf(sheet, "Commandes en ligne")).toBe(
      [
        "Fiche de questions · Commandes en ligne",
        "1 / 2 points traités",
        "D1 · Titre D1 : Validé\n  D’accord",
        "Q1 · Titre Q1 (Catalogue) : à traiter",
        "Q2 · Titre Q2 : Répondu (retiré par la session)\n  Oui\n  mais tard",
      ].join("\n\n"),
    );
  });
});

describe("sheetErrorText", () => {
  it("words the sheet's own refusals, else as a reply's", () => {
    expect(sheetErrorText("sheet_message_too_long", "x")).toBe("Le message dépasserait 20 000 caractères : choisis moins de points.");
    expect(sheetErrorText("queue_full", "x")).toBe("5 messages ou 5 fichiers attendent déjà cette session.");
  });
});

describe("unsavedText (question-sheet BR-06)", () => {
  it("gives only a text typed here that differs from the point's own", () => {
    // Arrange, Act, Assert
    expect(unsavedText(null, "Retrait à 7 h")).toBeNull();
    expect(unsavedText("Retrait à 7 h", "Retrait à 7 h")).toBeNull();
    expect(unsavedText("Retrait à 8 h", "Retrait à 7 h")).toBe("Retrait à 8 h");
    expect(unsavedText("", "Retrait à 7 h")).toBe("");
  });
});
