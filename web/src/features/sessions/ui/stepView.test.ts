import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { editedLinesOf, endSummaryOf, fileViewsOf, lineChanges, pendingEditsOf, phaseText, planGroupsOf, progressOf, railText, stepErrorText } from "./stepView.ts";

type Step = NonNullable<Session["stepByStep"]>;
type File = Step["files"][number];

const file = (n: number, over: Partial<File> = {}): File => ({
  n, path: `api/src/f${String(n)}.ts`, component: "api", isTest: false, kind: "new", line: "", state: "upcoming", feedbacks: 0, isEdited: false, isAdded: false, ...over,
});

describe("planGroupsOf", () => {
  it("puts the tests first, then each component in the plan's order", () => {
    // Arrange
    const files = [file(1, { isTest: true }), file(2), file(3, { component: "web" }), file(4)];
    // Act
    const groups = planGroupsOf(files);
    // Assert
    expect(groups.map((g) => [g.label, g.files.map((f) => f.n)])).toEqual([["Tests", [1]], ["api", [2, 4]], ["web", [3]]]);
  });

  it("names a file with no component « Autres »", () => {
    expect(planGroupsOf([file(1, { component: null })]).map((g) => g.label)).toEqual(["Autres"]);
  });

  it("gives no group for an empty plan", () => {
    expect(planGroupsOf([])).toEqual([]);
  });
});

describe("progressOf", () => {
  it("counts the validated, current and upcoming files", () => {
    expect(progressOf([file(1, { state: "validated" }), file(2, { state: "validated" }), file(3, { state: "current" }), file(4)])).toEqual({ validated: 2, current: 1, upcoming: 1 });
  });
});

describe("railText", () => {
  it("says a validated file's feedbacks and the person's edits", () => {
    expect(railText(file(1, { state: "validated", feedbacks: 2, isEdited: true }))).toBe("Validé · 2 retours · modifié par toi");
  });

  it("says one feedback in the singular", () => {
    expect(railText(file(1, { state: "validated", feedbacks: 1 }))).toBe("Validé · 1 retour");
  });

  it("says the current file waits and the others come", () => {
    expect(railText(file(1, { state: "current" }))).toBe("À valider");
    expect(railText(file(1))).toBe("À venir");
  });
});

describe("phaseText", () => {
  const step = (over: Partial<Step>): Step => ({ wait: null, step: "plan", lane: null, stage: null, files: [file(1), file(2)], reused: [], current: null, version: 1, change: null, at: "2026-12-19T10:00:00Z", ...over });

  it("reads the plan", () => {
    expect(phaseText(step({ step: "plan" }))).toBe("Construction · plan");
  });

  it("reads the file at work, its number among the plan's", () => {
    expect(phaseText(step({ step: "file", current: 2 }))).toBe("Construction · fichier 2 sur 2");
  });

  it("reads a plan change before its file as that file", () => {
    expect(phaseText(step({ step: "change", current: 1 }))).toBe("Construction · fichier 1 sur 2");
  });

  it("reads the verification once done", () => {
    expect(phaseText(step({ step: "done" }))).toBe("Construction · vérification");
  });
});

describe("endSummaryOf", () => {
  it("counts the files, those the person edited, the feedbacks and the files added on the way", () => {
    expect(endSummaryOf([file(1, { isEdited: true, feedbacks: 2 }), file(2, { isAdded: true, feedbacks: 1 }), file(3)])).toEqual({ count: 3, edited: 1, feedbacks: 3, added: 1 });
  });
});

describe("lineChanges", () => {
  it("counts no change between equal texts", () => {
    expect(lineChanges("a\nb\n", "a\nb\n")).toEqual({ added: 0, removed: 0 });
  });

  it("counts lines added and removed in the middle", () => {
    expect(lineChanges("a\nb\nc\nd\n", "a\nx\ny\nc\nd\n")).toEqual({ added: 2, removed: 1 });
  });

  it("counts a line kept between two changes as kept", () => {
    expect(lineChanges("a\nb\nc\n", "x\nb\ny\n")).toEqual({ added: 2, removed: 2 });
  });

  it("counts every line of a new text as added", () => {
    expect(lineChanges("", "a\nb")).toEqual({ added: 2, removed: 0 });
  });
});

describe("editedLinesOf", () => {
  it("gives no line while the text is the session's", () => {
    expect(editedLinesOf("a\nb\n", "a\nb\n")).toEqual([]);
  });

  it("marks the lines the person changed or added, numbered in their text", () => {
    expect(editedLinesOf("a\nb\nc\n", "a\nB\nc\n")).toEqual([2]);
    expect(editedLinesOf("a\nb\n", "a\nb\nc\nd\n")).toEqual([3, 4]);
  });

  it("marks the line where lines were removed", () => {
    expect(editedLinesOf("a\nb\nc\n", "a\nc\n")).toEqual([2]);
  });

  it("marks two edits apart on their own lines, never the lines kept between them", () => {
    // Arrange
    const session = "1\n2\n3\n4\n5\n6\n7\n8\n";

    // Act
    const lines = editedLinesOf(session, "1\nB\n3\n4\n5\n6\nG\n8\n");

    // Assert
    expect(lines).toEqual([2, 7]);
  });

  it("marks a removal at the end on the text's last line", () => {
    expect(editedLinesOf("a\nb", "a")).toEqual([1]);
  });
});

describe("pendingEditsOf", () => {
  const shown = { path: "api/src/f1.ts", hash: "h1" };

  it("keeps the edits made on the file shown", () => {
    expect(pendingEditsOf({ path: "api/src/f1.ts", hash: "h1", content: "x" }, shown)).toBe("x");
  });

  it("drops edits made on another file or another version of it", () => {
    expect(pendingEditsOf({ path: "api/src/f2.ts", hash: "h1", content: "x" }, shown)).toBeNull();
    expect(pendingEditsOf({ path: "api/src/f1.ts", hash: "h0", content: "x" }, shown)).toBeNull();
  });

  it("reads nothing from a missing or malformed store", () => {
    expect(pendingEditsOf(null, shown)).toBeNull();
    expect(pendingEditsOf({ path: "api/src/f1.ts", hash: "h1" }, shown)).toBeNull();
    expect(pendingEditsOf("x", shown)).toBeNull();
  });
});

describe("fileViewsOf", () => {
  it("opens a new file whole, with no other view", () => {
    expect(fileViewsOf({ base: null, seen: null })).toEqual({ views: ["whole"], first: "whole" });
  });

  it("opens a changed file on what changes, beside the whole file", () => {
    expect(fileViewsOf({ base: "a", seen: null })).toEqual({ views: ["changes", "whole"], first: "changes" });
  });

  it("opens a version after a feedback on what changed since the person's reading", () => {
    expect(fileViewsOf({ base: "a", seen: { version: 1, content: "b" } })).toEqual({ views: ["since", "changes", "whole"], first: "since" });
    expect(fileViewsOf({ base: null, seen: { version: 1, content: "b" } })).toEqual({ views: ["since", "whole"], first: "since" });
  });
});

describe("stepErrorText", () => {
  it("words a file changed on disk", () => {
    expect(stepErrorText("step_file_changed", "x")).toBe("Le fichier a changé sur le disque depuis que tu l’as ouvert : recharge-le avant de valider.");
  });

  it("words a step the session no longer waits on", () => {
    expect(stepErrorText("step_not_waiting", "")).toBe("La session n’attend plus cette étape : elle a déjà avancé.");
  });

  it("falls back on the API's words for a code it does not know", () => {
    expect(stepErrorText(null, "Boom")).toBe("Boom");
  });
});
