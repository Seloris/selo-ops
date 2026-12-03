import { describe, expect, it } from "vitest";
import { nestSessions, treeCards, treeGuides, type Agent, type Session } from "../data/sessionView.ts";
import { categoryAutoText, categoryBadges, categoryCalmText, categoryCount, isRecetteFull, splitCategories, underLine } from "./categories.ts";

let counter = 0;
const session = (overrides: Partial<Session> = {}): Session => {
  counter += 1;
  return {
    id: `s${counter}`,
    projectId: "p-ledger",
    parentId: null,
    state: "turn-ended",
    isClosed: false,
    isArchived: false,
    isStopped: false,
    isBugMonitor: false,
    isDevAgent: false,
    isResearch: false,
    isRecette: false,
    pendingProposals: 0,
    attention: null,
    isLanding: false,
    isOrchestrator: false,
    updatedAt: "2026-11-23T10:00:00.000Z",
    ...overrides,
  } as Session;
};

const qa = (lastRecette: Agent["lastRecette"]): Agent => ({ projectId: "p", targetId: "t", kind: "qaTester", sessionId: null, isEnabled: true, model: "default", pendingProposals: 0, lastRecette });

describe("splitCategories (sessions-live FR-137)", () => {
  it("takes each research and recette tree out of the rest, in order, children with their root", () => {
    const free = session({ id: "free", state: "working" });
    const research = session({ id: "r1", isResearch: true });
    const child = session({ id: "r1-child", parentId: "r1" });
    const recette = session({ id: "q1", isRecette: true });
    const { rest, groups } = splitCategories(nestSessions([free, research, child, recette]), new Set());
    expect(rest.sessions.map((s) => s.id)).toEqual(["free"]);
    expect(groups.map((g) => [g.category, g.nested.sessions.map((s) => s.id)])).toEqual([
      ["research", ["r1", "r1-child"]],
      ["recette", ["q1"]],
    ]);
  });

  it("keeps a pinned research in its category, its tree in `pinned` too, shown folded", () => {
    const pinned = session({ id: "r1", isResearch: true });
    const child = session({ id: "r1-child", parentId: "r1" });
    const other = session({ id: "r2", isResearch: true });
    const { rest, groups } = splitCategories(nestSessions([pinned, child, other]), new Set(["r1"]));
    expect(rest.sessions).toEqual([]);
    expect(groups.map((g) => [g.category, g.nested.sessions.map((s) => s.id), g.pinned.sessions.map((s) => s.id)])).toEqual([["research", ["r1", "r1-child", "r2"], ["r1", "r1-child"]]]);
  });

  it("counts a research tree as pinned when a sub-session not archived is", () => {
    const research = session({ id: "r1", isResearch: true });
    const child = session({ id: "r1-child", parentId: "r1" });
    const { groups } = splitCategories(nestSessions([research, child]), new Set(["r1-child"]));
    expect(groups[0]?.pinned.sessions.map((s) => s.id)).toEqual(["r1", "r1-child"]);
  });

  it("leaves an empty category out", () => {
    const { rest, groups } = splitCategories(nestSessions([session({ id: "free" })]), new Set());
    expect(rest.sessions.map((s) => s.id)).toEqual(["free"]);
    expect(groups).toEqual([]);
  });
});

describe("underLine (sessions-live FR-137)", () => {
  it("puts every tree one level deeper, on one card, its line stopping at the last one", () => {
    const first = session({ id: "r1", isResearch: true });
    const successor = session({ id: "r1-next", isResearch: true, parentId: "r1" });
    const last = session({ id: "r2", isResearch: true, updatedAt: "2026-11-23T09:00:00.000Z" });
    const nested = nestSessions([first, successor, last]);
    const { sessions, nodes } = underLine(nested);
    const depthOf = (id: string) => nodes.get(id)?.depth ?? 0;
    expect(sessions.map((s) => [s.id, depthOf(s.id)])).toEqual([["r1", 1], ["r1-next", 2], ["r2", 1]]);
    expect(treeCards(sessions, depthOf)).toHaveLength(1);
    const guides = treeGuides(sessions, depthOf);
    expect(guides.get("r1")).toMatchObject({ isLast: false, hasChildShown: true });
    expect(guides.get("r1-next")).toMatchObject({ isLast: true, openLevels: [true] });
    expect(guides.get("r2")).toMatchObject({ isLast: true });
    expect(nested.nodes.get("r1")).toMatchObject({ depth: 0, childCount: 1 });
  });
});

describe("categoryBadges and categoryCount (sessions-live FR-138)", () => {
  it("rolls up the sessions to validate, at work and stopped, a closed research waiting counted", () => {
    const list = [
      session({ isResearch: true, state: "job-done", isClosed: true, pendingProposals: 2, attention: { kind: "proposals", isRead: false } }),
      session({ isResearch: true, state: "working" }),
      session({ isResearch: true, state: "stopped" }),
      session({ isResearch: true, isArchived: true, state: "working" }),
    ];
    expect(categoryBadges(list)).toEqual({ toValidate: 1, working: 1, stopped: 1 });
    expect(categoryCount(list)).toBe(3);
  });
});

describe("categoryAutoText (sessions-live FR-139)", () => {
  it("says why the line unfolded by itself, nothing while none waits", () => {
    expect(categoryAutoText("research", [session({ isResearch: true, state: "turn-ended", pendingProposals: 1, attention: { kind: "proposals", isRead: false } })])).toBe("Déplié de lui-même : une recherche attend ton oui");
    expect(categoryAutoText("recette", [session({ isRecette: true, state: "stopped" })])).toBe("Déplié de lui-même : une recette s’est arrêtée");
    expect(categoryAutoText("recette", [session({ isRecette: true, state: "working" })])).toBeNull();
  });
});

describe("categoryCalmText and isRecetteFull (sessions-live FR-138)", () => {
  it("reads the last recette reported, else « au calme » while nothing runs nor waits", () => {
    const quiet = { toValidate: 0, working: 0, stopped: 0 };
    const reported = qa({ mode: "free", request: null, launchedAt: "2026-11-23T09:00:00.000Z", state: "reported", counts: { passed: 9, failed: 2, blocked: 1 } });
    expect(categoryCalmText("recette", reported, { ...quiet, working: 1 })).toBe("dernière : 9 OK · 2 KO · 1 bloqué(s)");
    expect(categoryCalmText("research", undefined, quiet)).toBe("au calme");
    expect(categoryCalmText("research", undefined, { ...quiet, working: 1 })).toBeNull();
  });

  it("is full while two recettes of the project work", () => {
    const working = () => session({ isRecette: true, state: "working" });
    expect(isRecetteFull([working()])).toBe(false);
    expect(isRecetteFull([working(), working()])).toBe(true);
  });
});
