import { describe, expect, it } from "vitest";
import { answersMessageOf, mergeUpdate, openNumbersOf, sendStateOf, statusOf, toSend } from "../../src/features/question-sheets/question-sheets.points.js";
import { isSheetPrompt, parseSheet, SHEET_PROMPT_MAX, sheetRequestOf } from "../../src/features/question-sheets/question-sheets.prompt.js";
import { buildPointInput, buildSheetPoint } from "../factories.js";

// `question-sheet` BR-02, BR-03, BR-05, BR-07 to BR-09: the sheet's rules, no I/O.

const AT = "2026-01-01T11:20:00.000Z";
const merge = (existing: ReturnType<typeof buildSheetPoint>[], next: ReturnType<typeof buildPointInput>[]) => new Map(mergeUpdate("s1", existing, next, AT).map((p) => [p.number, p]));

describe("a point's status", () => {
  it.each([
    ["open with neither", {}, "open"],
    ["validated on « D'accord », a note beside it", { isAgreed: true, text: "Sans supplément." }, "validated"],
    ["answered on the person's text", { text: "Non." }, "answered"],
    ["open on a blank text", { text: " \n" }, "open"],
    ["open once the session changed it, the text kept", { text: "Non.", isReopened: true }, "open"],
    ["in discussion whatever it had", { isAgreed: true, text: "Non.", discussionId: "d1" }, "discussed"],
  ] as const)("is %s", (_name, fields, status) => {
    expect(statusOf(buildSheetPoint(fields))).toBe(status);
  });
});

describe("mergeUpdate", () => {
  it("leaves a changed point in its discussion, what the person had treated reopened underneath", () => {
    // Act
    const point = merge([buildSheetPoint({ number: "D1", isAgreed: true, discussionId: "d1" })], [buildPointInput({ number: "D1", proposal: "Autre." })]).get("D1");

    // Assert
    expect(point).toMatchObject({ discussionId: "d1", isReopened: true, isAgreed: false, previous: { status: "validated" } });
    expect(statusOf(point!)).toBe("discussed");
  });

  it("keeps a point once discussed that the session drops, its discussion ended or not", () => {
    expect(mergeUpdate("s1", [buildSheetPoint({ number: "D1" })], [], AT, new Set(["D1"]))[0]?.presence).toBe("withdrawn");
  });

  it("keeps the number, the answer and the send mark of an unchanged point", () => {
    // Arrange
    const old = buildSheetPoint({ number: "D1", isAgreed: true, sent: { isAgreed: true, text: "", at: AT } });

    // Act
    const point = merge([old], [buildPointInput({ number: "D1" })]).get("D1");

    // Assert
    expect(point).toEqual(old);
  });

  it("brings a treated point whose text changed back to « à traiter », its old text and the person's kept", () => {
    // Arrange
    const old = buildSheetPoint({ number: "Q1", text: "Garder PAIN7.", proposal: "Vérifier.", sent: { isAgreed: false, text: "Garder PAIN7.", at: AT } });

    // Act
    const point = merge([old], [buildPointInput({ number: "Q1", proposal: "Choisir PAIN7." })]).get("Q1");

    // Assert
    expect(point).toMatchObject({ proposal: "Choisir PAIN7.", text: "Garder PAIN7.", isReopened: true, sent: null, previous: { proposal: "Vérifier.", at: AT, status: "answered" } });
    expect(statusOf(point!)).toBe("open");
  });

  it("marks no change on a point the person had not treated", () => {
    expect(merge([buildSheetPoint({ number: "D1" })], [buildPointInput({ number: "D1", context: "Autre." })]).get("D1")).toMatchObject({ context: "Autre.", previous: null, isReopened: false });
  });

  it("marks a new number « Nouveau » in an update, not in the first sheet", () => {
    expect(merge([], [buildPointInput({ number: "D1" })]).get("D1")?.isNew).toBe(false);
    expect(merge([buildSheetPoint({ number: "D1" })], [buildPointInput({ number: "D1" }), buildPointInput({ number: "D2" })]).get("D2")?.isNew).toBe(true);
  });

  it("removes a dropped point the person left alone, and keeps « Retiré par la session » one they wrote on or validated", () => {
    // Act
    const points = merge([buildSheetPoint({ number: "D1" }), buildSheetPoint({ number: "D2", isAgreed: true }), buildSheetPoint({ number: "Q1", text: "Non." })], []);

    // Assert
    expect([...points.values()].map((p) => [p.number, p.presence])).toEqual([["D1", "removed"], ["D2", "withdrawn"], ["Q1", "withdrawn"]]);
  });

  it("gives back a withdrawn point an update brings back, its answer with it", () => {
    expect(merge([buildSheetPoint({ number: "D2", isAgreed: true, presence: "withdrawn" })], [buildPointInput({ number: "D2" })]).get("D2")).toMatchObject({ presence: "active", isAgreed: true });
  });
});

describe("the send", () => {
  it("tells an answer queued, sent, then changed since", () => {
    const sent = { isAgreed: true, text: "", at: AT };
    expect(sendStateOf(buildSheetPoint({ isAgreed: true }))).toBeNull();
    expect(sendStateOf(buildSheetPoint({ isAgreed: true, pending: [{ itemId: "i1", isAgreed: true, text: "" }] }))).toBe("queued");
    expect(sendStateOf(buildSheetPoint({ isAgreed: true, sent }))).toBe("sent");
    expect(sendStateOf(buildSheetPoint({ isAgreed: true, text: "Sans supplément.", sent }))).toBe("changed");
  });

  it("takes by default what is treated and new or changed, and counts a treated one left out of the pick as open", () => {
    // Arrange
    const points = [
      buildSheetPoint({ number: "D1", isAgreed: true, sent: { isAgreed: true, text: "", at: AT } }),
      buildSheetPoint({ number: "D2", isAgreed: true }),
      buildSheetPoint({ number: "Q1", text: "Non." }),
      buildSheetPoint({ number: "Q2" }),
      buildSheetPoint({ number: "Q3", presence: "withdrawn" }),
    ];

    // Assert
    expect(toSend(points).map((p) => p.number)).toEqual(["D2", "Q1"]);
    expect(openNumbersOf(points, new Set(["D2"]))).toEqual(["Q1", "Q2"]);
  });

  it("writes each answer under its opener, a sub-session's point naming its session to relay", () => {
    // Arrange
    const picked = [
      buildSheetPoint({ number: "D15", title: "Emballage", isAgreed: true, text: "Sans supplément.\nDès lundi." }),
      buildSheetPoint({ number: "Q2", title: "Quel format ?", text: "Garder PAIN7.", sourceSessionId: "child-1", sourceSessionName: "Catalogue" }),
    ];

    // Act
    const message = answersMessageOf(picked, ["Q3"], false);

    // Assert
    expect(message).toBe(
      [
        "Réponses partielles. Restent ouverts : Q3. Avance sur ce que ces réponses débloquent, ne tranche pas le reste.",
        "Transmets à chaque session nommée les réponses de ses points, telles quelles.",
        "",
        "D15 · Emballage : d’accord",
        "  Sans supplément.",
        "  Dès lundi.",
        "",
        "Q2 · Quel format ? (session « Catalogue », child-1) : réponse",
        "  Garder PAIN7.",
      ].join("\n"),
    );
    expect(answersMessageOf(picked.slice(0, 1), [], false).startsWith("Toutes les réponses.\n")).toBe(true);
    expect(answersMessageOf([], ["Q1"], true).startsWith("Fiche close. Sans réponse : Q1. ")).toBe(true);
    for (const isClosing of [true, false]) expect(isSheetPrompt(answersMessageOf(picked, ["Q3"], isClosing))).toBe(true);
  });
});

describe("parseSheet", () => {
  const shape = (points: unknown[]) => JSON.stringify({ sheetId: "f1", points });
  const good = { number: "Q1", title: "Quel format ?", context: "La caisse écrit PAIN7." };
  const parse = (body: string | undefined) => parseSheet(body, { sheetId: "f1", subSessions: new Map([["child-1", "Catalogue"]]), removed: new Set(["D9"]) });

  it("reads a whole shape, a question without a recommendation and a sub-session's point included", () => {
    expect(parse(shape([good, { ...good, number: "D1", proposal: "PAIN7", sessionId: "child-1" }]))).toEqual({
      points: [
        { ...good, proposal: null, sourceSessionId: null, sourceSessionName: null },
        { ...good, number: "D1", proposal: "PAIN7", sourceSessionId: "child-1", sourceSessionName: "Catalogue" },
      ],
    });
  });

  it.each([
    ["no block", undefined, "La réponse ne contient pas de fiche."],
    ["broken JSON", "{", "Le bloc de la fiche n’est pas un JSON valide."],
    ["another sheet's id", JSON.stringify({ sheetId: "f2", points: [] }), "L’identifiant n’est pas celui de cette fiche."],
    ["a missing context", shape([{ ...good, number: "Q2", context: undefined }]), "Q2 : le contexte manque."],
    ["a title too long", shape([{ ...good, title: "x".repeat(201) }]), "Q1 : le titre dépasse 200 caractères."],
    ["a decision without its text", shape([{ ...good, number: "D1" }]), "D1 : la décision manque."],
    ["a number twice", shape([good, good]), "Q1 : le numéro est en double."],
    ["a wrong number", shape([{ ...good, number: "X1" }]), "Point 1 : le numéro est illisible."],
    ["a removed number back", shape([{ ...good, number: "D9", proposal: "PAIN7" }]), "D9 : ce numéro a déjà servi à un point retiré."],
    ["a session that is no child", shape([{ ...good, sessionId: "other" }]), "Q1 : la session nommée n’est pas une sous-session."],
    ["over 100 points", shape(Array.from({ length: 101 }, (_, i) => ({ ...good, number: `Q${String(i + 1)}` }))), "La fiche dépasse 100 points."],
    ["points that are no list", JSON.stringify({ sheetId: "f1", points: "Q1" }), "La liste des points manque."],
    ["a point that is no object", shape(["Q1"]), "Point 1 : le point n’a pas la forme attendue."],
  ])("gives the reason of %s", (_name, body, reason) => {
    expect(parse(body)).toEqual({ reason });
  });
});

describe("sheetRequestOf", () => {
  const ask = (points: ReturnType<typeof buildSheetPoint>[]) => sheetRequestOf({ sheetId: "f1", requestId: "r1", sessionId: "s1", apiUrl: "http://127.0.0.1:3000", points, subSessions: new Map() });

  it("gives the current points to copy, never an answer, and the numbers never to use again", () => {
    // Act
    const prompt = ask([buildSheetPoint({ number: "D1", text: "Réponse privée" }), buildSheetPoint({ number: "D2", presence: "removed" })]);

    // Assert
    expect(isSheetPrompt(prompt)).toBe(true);
    expect(prompt).toContain('{"number":"D1"');
    expect(prompt).not.toContain("Réponse privée");
    expect(prompt).toContain("Numbers never to use again: D2.");
  });

  it("stays within 20 000 characters, the points left out read at an address", () => {
    // Act
    const prompt = ask(Array.from({ length: 100 }, (_, i) => buildSheetPoint({ number: `Q${String(i + 1)}`, context: "x".repeat(4000) })));

    // Assert
    expect(prompt.length).toBeLessThanOrEqual(SHEET_PROMPT_MAX);
    expect(prompt).toContain('{"number":"Q1"');
    expect(prompt).toContain("Q100): GET http://127.0.0.1:3000/v1/sessions/s1/question-sheet/source");
  });
});
