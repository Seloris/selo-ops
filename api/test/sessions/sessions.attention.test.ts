import { describe, expect, it } from "vitest";
import { attentionKeysOf, attentionOf } from "../../src/features/sessions/sessions.attention.js";
import type { SessionState } from "../../src/features/sessions/sessions.schema.js";

// `session` BR-61: the one rule deciding what a session asks of the person, and the keys « J'ai lu » marks.

const session = (state: SessionState, extra: { isResearch?: boolean; isClosed?: boolean; isArchived?: boolean; waits?: { stamp: string; kind: "question" | "permission" }[] } = {}) => ({
  id: "s",
  runId: "r",
  state,
  isResearch: false,
  isClosed: false,
  isArchived: false,
  waits: [],
  ...extra,
});

describe("attentionKeysOf", () => {
  it("gives a research's proposals over the state they replace, closed too, but not over a question", () => {
    expect(attentionKeysOf(session("awaiting-commit", { isResearch: true }), ["q:0"])).toEqual({ kind: "proposals", store: "proposals", keys: ["q:0"] });
    expect(attentionKeysOf(session("job-done", { isResearch: true, isClosed: true }), ["q:0"])?.kind).toBe("proposals");
    expect(attentionKeysOf(session("awaiting-answer", { isResearch: true }), ["q:0"])?.kind).toBe("question");
  });

  it("keys waits by stamp, a permission among them making it one, else the run", () => {
    expect(attentionKeysOf(session("awaiting-answer", { waits: [{ stamp: "a", kind: "question" }, { stamp: "b", kind: "permission" }] }), [])).toEqual({ kind: "permission", store: "stamps", keys: ["a", "b"] });
    expect(attentionKeysOf(session("awaiting-answer"), [])).toEqual({ kind: "question", store: "runs", keys: ["s:r"] });
    expect(attentionKeysOf(session("awaiting-permission"), [])).toEqual({ kind: "permission", store: "runs", keys: ["permission:s:r"] });
    expect(attentionKeysOf(session("awaiting-commit"), [])).toEqual({ kind: "commit", store: "runs", keys: ["commit:s:r"] });
  });

  it("asks nothing in another state, closed, or archived", () => {
    expect(attentionKeysOf(session("turn-ended"), [])).toBeNull();
    expect(attentionKeysOf(session("awaiting-commit", { isClosed: true }), [])).toBeNull();
    expect(attentionKeysOf(session("job-done", { isResearch: true, isArchived: true }), ["q:0"])).toBeNull();
  });
});

describe("attentionOf", () => {
  it("is read only once every key is marked read", () => {
    const keys = { kind: "question" as const, store: "stamps" as const, keys: ["a", "b"] };
    const reads = (stamps: string[]) => ({ stamps: new Set(stamps), runs: new Set<string>(), proposals: new Set<string>() });
    expect(attentionOf(keys, reads(["a"]))).toEqual({ kind: "question", isRead: false });
    expect(attentionOf(keys, reads(["a", "b"]))).toEqual({ kind: "question", isRead: true });
    expect(attentionOf(null, reads([]))).toBeNull();
  });
});
