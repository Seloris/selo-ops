import { describe, expect, it } from "vitest";
import {
  commentsToKeepAgain,
  editsAfter,
  editedLinesOf,
  fileViewsOf,
  finishBlockOf,
  firstToReadOf,
  guidedErrorText,
  guidedGroupsOf,
  keptCommentsOf,
  lineChanges,
  nextToReadOf,
  parsePending,
  progressOf,
  railText,
  shownEditsOf,
  withPending,
  type GuidedFile,
} from "./guidedView.ts";

const file = (path: string, over: Partial<GuidedFile> = {}): GuidedFile => ({ path, from: null, component: "api", isTest: false, kind: "new", line: "", answer: null, state: "to-read", isEdited: false, comment: null, ...over });
const kept = (text: string, hasEdits = false): GuidedFile["comment"] => ({ text, state: "kept", hasEdits });

describe("guidedGroupsOf", () => {
  it("groups the files by component in the review's order, a component's tests after its code", () => {
    // Arrange
    const files = [file("a.ts"), file("a.test.ts", { isTest: true }), file("b.tsx", { component: "web" }), file("x.mjs", { component: null })];
    // Act
    const groups = guidedGroupsOf(files);
    // Assert
    expect(groups.map((g) => [g.label, g.files.map((f) => f.path)])).toEqual([["api", ["a.ts", "a.test.ts"]], ["web", ["b.tsx"]], ["Autres", ["x.mjs"]]]);
  });

  it("gives no group without a file", () => {
    expect(guidedGroupsOf([])).toEqual([]);
  });
});

describe("progressOf", () => {
  it("counts a file changed since its reading among those to read", () => {
    expect(progressOf([file("a", { state: "validated" }), file("b", { state: "commented" }), file("c"), file("d", { state: "changed" })])).toEqual({ validated: 1, commented: 1, toRead: 2 });
  });
});

describe("railText", () => {
  it("says each state, and the person's edits", () => {
    expect(railText(file("a", { state: "validated", isEdited: true }))).toBe("Validé · modifié par toi");
    expect(railText(file("a", { state: "commented" }))).toBe("Commenté");
    expect(railText(file("a"))).toBe("À relire");
    expect(railText(file("a", { state: "changed" }))).toBe("Changé depuis ta lecture");
  });
});

describe("the file shown", () => {
  const files = [file("a", { state: "validated" }), file("b", { state: "changed" }), file("c", { state: "commented" }), file("d")];

  it("opens on the first file to read, else on the first one", () => {
    expect(firstToReadOf(files)).toBe("b");
    expect(firstToReadOf([file("a", { state: "validated" })])).toBe("a");
    expect(firstToReadOf([])).toBeNull();
  });

  it("goes on to the next file to read, back at the top past the last", () => {
    expect(nextToReadOf(files, "b")).toBe("d");
    expect(nextToReadOf(files, "d")).toBe("b");
    expect(nextToReadOf([file("a", { state: "validated" }), file("b")], "b")).toBeNull();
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

  it("reads a line the same whatever its ending, a commit's LF against a disk's CRLF", () => {
    expect(lineChanges("a\nb\nc\n", "a\r\nB\r\nc\r\n")).toEqual({ added: 1, removed: 1 });
    expect(lineChanges("a\nb\n", "a\r\nb\r\n")).toEqual({ added: 0, removed: 0 });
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

describe("the pending edits", () => {
  it("come back after a reload, a malformed entry left out", () => {
    // Arrange
    const map = withPending({}, "a.ts", { hash: "h1", content: "x", isKept: true });
    // Act
    const read = parsePending({ ...(JSON.parse(JSON.stringify(map)) as object), "b.ts": { hash: "h1" }, "c.ts": null });
    // Assert
    expect(read).toEqual({ "a.ts": { hash: "h1", content: "x", isKept: true } });
    expect([parsePending(null), parsePending("x")]).toEqual([{}, {}]);
  });

  it("are dropped for one file, the others kept", () => {
    const map = { a: { hash: "h", content: "1", isKept: false }, b: { hash: "h", content: "2", isKept: false } };
    expect(Object.keys(withPending(map, "a", null))).toEqual(["b"]);
  });

  it("apply to the version they were made on, and are stale on another, never lost", () => {
    const entry = { hash: "h1", content: "x", isKept: false };
    expect(shownEditsOf(entry, { hash: "h1", content: "y" })).toEqual({ edits: "x", isStale: false });
    expect(shownEditsOf(entry, { hash: "h2", content: "y" })).toEqual({ edits: null, isStale: true });
    expect(shownEditsOf(entry, { hash: "h1", content: null })).toEqual({ edits: null, isStale: true });
  });

  it("are none once the file holds them, or without any", () => {
    expect(shownEditsOf({ hash: "h1", content: "x", isKept: false }, { hash: "h2", content: "x" })).toEqual({ edits: null, isStale: false });
    expect(shownEditsOf(undefined, { hash: "h1", content: "x" })).toEqual({ edits: null, isStale: false });
  });
});

describe("editsAfter", () => {
  const shown = { hash: "h1", content: "a" };

  it("takes the file put back in the editor once the edits are cleared for no edit, a kept comment's edits or not", () => {
    expect([editsAfter("a", null, shown, true), editsAfter("a", null, shown, false), editsAfter("b", "b", shown, true)]).toEqual([undefined, undefined, undefined]);
  });

  it("keeps what the person types, and drops it back at the file as it is, unless a kept comment holds edits", () => {
    expect(editsAfter("b", null, shown, false)).toEqual({ hash: "h1", content: "b", isKept: false });
    expect(editsAfter("a", "b", shown, false)).toBeNull();
    expect(editsAfter("a", "b", shown, true)).toEqual({ hash: "h1", content: "a", isKept: false });
  });
});

describe("the comments to send", () => {
  it("counts those kept, not those sent nor answered", () => {
    const files = [file("a", { comment: kept("x") }), file("b", { comment: { text: "y", state: "sent", hasEdits: false } }), file("c", { comment: { text: "z", state: "answered", hasEdits: false } }), file("d")];
    expect(keptCommentsOf(files).map((f) => f.path)).toEqual(["a"]);
  });

  it("keeps again a comment whose edits changed since, never one up to date or with no edits here", () => {
    const files = [file("a", { comment: kept("x", true) }), file("b", { comment: kept("y", true) }), file("c", { comment: kept("z", true) }), file("d")];
    const map = { a: { hash: "h", content: "new", isKept: false }, b: { hash: "h", content: "same", isKept: true }, d: { hash: "h", content: "alone", isKept: false } };
    expect(commentsToKeepAgain(files, map)).toEqual([{ text: "x", file: { path: "a", hash: "h", content: "new" } }]);
  });
});

describe("finishBlockOf", () => {
  const done = file("api/a.ts", { state: "validated" });

  it("waits for every file, every comment and every edit of this browser", () => {
    expect(finishBlockOf([done, file("b")], {}, null)).toBe("Il reste des fichiers à valider.");
    expect(finishBlockOf([done, file("b", { state: "commented", comment: kept("x") })], {}, null)).toBe("Des retours attendent d’être envoyés.");
    expect(finishBlockOf([done], { "api/a.ts": { hash: "h", content: "x", isKept: false } }, null)).toBe("Tes modifications de a.ts attendent d’être validées ou annulées.");
  });

  it("waits for a comment written and not kept, the shown file's included (sessions-live FR-228)", () => {
    expect(finishBlockOf([done], {}, "api/a.ts")).toBe("Un retour écrit n’est pas gardé : a.ts");
    expect(finishBlockOf([done, file("b")], {}, "api/a.ts")).toBe("Il reste des fichiers à valider.");
  });

  it("lets go once every file is validated and nothing waits", () => {
    expect(finishBlockOf([done], {}, null)).toBeNull();
  });
});

describe("fileViewsOf", () => {
  it("opens a new file whole, with no other view", () => {
    expect(fileViewsOf({ base: null, seen: null })).toEqual({ views: ["whole"], first: "whole" });
  });

  it("opens a changed file on what changes, beside the whole file", () => {
    expect(fileViewsOf({ base: "a", seen: null })).toEqual({ views: ["changes", "whole"], first: "changes" });
  });

  it("opens a file changed since the person's reading on that, an empty reading included", () => {
    expect(fileViewsOf({ base: "a", seen: "b" })).toEqual({ views: ["since", "changes", "whole"], first: "since" });
    expect(fileViewsOf({ base: null, seen: "" })).toEqual({ views: ["since", "whole"], first: "since" });
  });
});

describe("guidedErrorText", () => {
  it("words every refusal of the guided review in French", () => {
    const codes = ["not_open", "not_waiting", "file_unknown", "file_changed", "file_missing", "file_outside", "file_read_only", "file_too_large", "no_comment", "comments_too_large", "unfinished"];
    expect(codes.filter((code) => guidedErrorText(`guided_${code}`, "API detail").includes("API detail"))).toEqual([]);
  });

  it("words the reply's own refusals, and falls back on the API's words for a code it does not know", () => {
    expect(guidedErrorText("run_changed", "API detail")).not.toBe("API detail");
    expect(guidedErrorText(null, "Boom")).toBe("Boom");
  });
});
