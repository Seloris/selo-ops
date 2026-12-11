import { describe, expect, it } from "vitest";
import { fullIdsIn, isRefText, markRefs, refTitleText, resolveRef, splitRefs, type MdNode } from "./sessionRefs.ts";

const FULL = "c6d37c64-1a2b-4c3d-8e9f-0123456789ab";
const OTHER = "c6d37c64-ffff-4c3d-8e9f-0123456789ab";
const sessions = [
  { id: FULL, title: "Seed and V1 import" },
  { id: "aaaa1111-1a2b-4c3d-8e9f-0123456789ab", title: "Other" },
];

describe("splitRefs", () => {
  it("cuts the text around a short and a full id", () => {
    expect(splitRefs(`ask c6d37c64, then ${FULL}.`)).toEqual([
      { text: "ask ", isRef: false },
      { text: "c6d37c64", isRef: true },
      { text: ", then ", isRef: false },
      { text: FULL, isRef: true },
      { text: ".", isRef: false },
    ]);
  });

  it("never takes 8 hex characters inside a longer word", () => {
    expect(splitRefs("sha 4a731d0b9e8f7c6d5e4f3a2b1c0d9e8f7a6b5c4d").every((p) => !p.isRef)).toBe(true);
    expect(splitRefs("x_c6d37c64 c6d37c64-v2 abcc6d37c64").every((p) => !p.isRef)).toBe(true);
  });

  it("finds an id in a file path", () => {
    expect(splitRefs(`~/.claude/projects/p/${FULL}.jsonl`).filter((p) => p.isRef)).toEqual([{ text: FULL, isRef: true }]);
  });
});

describe("isRefText", () => {
  it("is true for a reference alone", () => {
    expect(isRefText("c6d37c64")).toBe(true);
    expect(isRefText("c6d37c64 x")).toBe(false);
    expect(isRefText("")).toBe(false);
  });
});

describe("fullIdsIn", () => {
  it("keeps the full ids only", () => expect(fullIdsIn(`c6d37c64 and ${FULL}`)).toEqual([FULL]));
});

describe("resolveRef", () => {
  it("names a session by its full id or its unique short form", () => {
    expect(resolveRef(FULL, sessions)?.title).toBe("Seed and V1 import");
    expect(resolveRef("c6d37c64", sessions)?.id).toBe(FULL);
  });

  it("names none for an unknown id or a short id shared by several", () => {
    expect(resolveRef("deadbeef", sessions)).toBeNull();
    expect(resolveRef("c6d37c64-0000-4c3d-8e9f-0123456789ab", sessions)).toBeNull();
    expect(resolveRef("c6d37c64", [...sessions, { id: OTHER, title: "Twin" }])).toBeNull();
  });
});

describe("refTitleText", () => {
  it("cuts a long title at about 40 characters", () => {
    expect(refTitleText("Short")).toBe("Short");
    expect(refTitleText("A request that is clearly longer than forty characters")).toBe("A request that is clearly longer than fo…");
  });
});

describe("markRefs", () => {
  const refsOf = (node: MdNode): string[] => (node.type === "sessionRef" ? [`${node.data?.hProperties.dataSessionRef}${node.data?.hProperties.dataCode ? ":code" : ""}`] : (node.children ?? []).flatMap(refsOf));

  it("marks an id in text, in bold and as inline code alone", () => {
    const tree: MdNode = {
      type: "root",
      children: [
        { type: "paragraph", children: [{ type: "text", value: "ask c6d37c64 now" }, { type: "strong", children: [{ type: "text", value: FULL }] }, { type: "inlineCode", value: "aaaa1111" }] },
      ],
    };
    markRefs(tree);
    expect(refsOf(tree)).toEqual(["c6d37c64", FULL, "aaaa1111:code"]);
  });

  it("leaves a code block, a link and inline code with more than an id", () => {
    const tree: MdNode = {
      type: "root",
      children: [
        { type: "code", value: "c6d37c64" },
        { type: "paragraph", children: [{ type: "link", children: [{ type: "text", value: "c6d37c64" }, { type: "inlineCode", value: "c6d37c64" }] }, { type: "inlineCode", value: "git show c6d37c64" }] },
      ],
    };
    markRefs(tree);
    expect(refsOf(tree)).toEqual([]);
  });
});

describe("ticket references", () => {
  const ticketsOf = (text: string) => splitRefs(text).flatMap((p) => (p.ticket === undefined ? [] : [p.ticket]));

  it("cuts a « #n » at the start, after a space or a bracket, beside a session id", () => {
    expect(splitRefs("#12 then (#7), c6d37c64")).toEqual([
      { text: "#12", isRef: false, ticket: 12 },
      { text: " then (", isRef: false },
      { text: "#7", isRef: false, ticket: 7 },
      { text: "), ", isRef: false },
      { text: "c6d37c64", isRef: true },
    ]);
  });

  it("leaves a « # » inside a word, an entity, a doubled one and one followed by letters", () => {
    expect(ticketsOf("abc#12 &#123; ##12 #12a x_#3 page/#4 #")).toEqual([]);
    expect(ticketsOf("#12-fix #12é café#12 #5٣")).toEqual([]);
  });

  it("leaves a « #n » inside a plain text's inline code, still linking one outside", () => {
    expect(ticketsOf("run `#2` then `git log #3` but #4")).toEqual([4]);
  });

  it("is never a session id alone", () => {
    expect(isRefText("#12")).toBe(false);
  });

  it("marks a ticket in text, never in a code block, a link or inline code", () => {
    const tree: MdNode = {
      type: "root",
      children: [
        { type: "code", value: "#1" },
        { type: "paragraph", children: [{ type: "text", value: "see #42." }, { type: "link", children: [{ type: "text", value: "#2" }] }, { type: "inlineCode", value: "#3" }] },
      ],
    };
    markRefs(tree);
    const marked = (node: MdNode): string[] => (node.type === "ticketRef" ? [String(node.data?.hProperties.dataTicketRef)] : (node.children ?? []).flatMap(marked));
    expect(marked(tree)).toEqual(["42"]);
  });
});
