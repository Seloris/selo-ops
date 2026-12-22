import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { detailActionsOf, dockKindOf, isEndOfThread, wholeQuestion, parseFoldedSections, toggleSection, waitKeyOf, type FoldedSections, panelTabsOf, parsePanelTab, shownPanelTab } from "./detailSections.ts";

const DEFAULTS = { panel: ["trail", "mergeClose"], fullscreen: [], version: 6 };

describe("parseFoldedSections", () => {
  it("keeps the known sections of each layout, once each", () => {
    expect(parseFoldedSections({ panel: ["usage", "agents", "usage"], fullscreen: ["usage"], version: 6 })).toEqual({ panel: ["usage", "agents"], fullscreen: ["usage"], version: 6 });
  });

  it("drops what is not a known section, the former « Ce qui est attendu », « Action suivante » and « Écran » among them", () => {
    expect(parseFoldedSections({ panel: ["usage", "files", "awaited", "next", "screen", 3, null], fullscreen: ["screen"], version: 6 })).toEqual({ panel: ["usage"], fullscreen: [], version: 6 });
  });

  it("folds the run's history and a landing's close in the usual view, nothing in full screen, by default", () => {
    expect(parseFoldedSections(undefined)).toEqual(DEFAULTS);
    expect(parseFoldedSections("files")).toEqual(DEFAULTS);
    expect(parseFoldedSections(["recap", "close"])).toEqual(DEFAULTS);
  });

  it("gives a set stored before the three columns the defaults", () => {
    expect(parseFoldedSections({ panel: ["trail", "files", "usage", "agents", "settings", "screen"], fullscreen: ["usage"], version: 2 })).toEqual(DEFAULTS);
  });

  it("keeps a set stored at 3 to 5, the past runs dropped and a landing's close folded", () => {
    expect(parseFoldedSections({ panel: ["usage"], fullscreen: [], version: 3 })).toEqual({ panel: ["usage", "mergeClose"], fullscreen: [], version: 6 });
    expect(parseFoldedSections({ panel: ["trail", "runs"], fullscreen: ["runs"], version: 4 })).toEqual({ panel: ["trail", "mergeClose"], fullscreen: [], version: 6 });
    expect(parseFoldedSections({ panel: [], fullscreen: [], version: 5 })).toEqual({ panel: ["mergeClose"], fullscreen: [], version: 6 });
  });

  it("keeps an empty list as nothing folded, and defaults a missing layout", () => {
    expect(parseFoldedSections({ panel: [], version: 6 })).toEqual({ panel: [], fullscreen: DEFAULTS.fullscreen, version: 6 });
    expect(parseFoldedSections({ fullscreen: ["usage"], version: 6 })).toEqual({ panel: DEFAULTS.panel, fullscreen: ["usage"], version: 6 });
  });
});

describe("toggleSection", () => {
  const folded: FoldedSections = { panel: ["usage"], fullscreen: [], version: 6 };

  it("folds an open section of one layout only", () => {
    expect(toggleSection(folded, "panel", "agents")).toEqual({ panel: ["usage", "agents"], fullscreen: [], version: 6 });
    expect(toggleSection(folded, "fullscreen", "agents")).toEqual({ panel: ["usage"], fullscreen: ["agents"], version: 6 });
  });

  it("opens a folded section", () => {
    expect(toggleSection(folded, "panel", "usage")).toEqual({ panel: [], fullscreen: [], version: 6 });
  });
});

describe("panel tabs", () => {
  it("reads a stored tab, « Session » the first time and for the former « Conversation »", () => {
    expect(parsePanelTab("files")).toBe("files");
    expect(parsePanelTab("details")).toBe("details");
    expect(parsePanelTab("screen")).toBe("screen");
    expect(parsePanelTab(undefined)).toBe("session");
    expect(parsePanelTab("conversation")).toBe("session");
  });

  it("leaves « Fichiers » out outside selo, and keeps « Détails » alone for a launch", () => {
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: false, hasScreen: false })).toEqual(["session", "details", "files"]);
    expect(panelTabsOf({ isOutsideSelo: true, isLaunch: false, hasScreen: false })).toEqual(["session", "details"]);
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: true, hasScreen: false })).toEqual(["details"]);
  });

  it("adds « Écran » last for a session that has a screen, a launch too", () => {
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: false, hasScreen: true })).toEqual(["session", "details", "files", "screen"]);
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: true, hasScreen: true })).toEqual(["details", "screen"]);
  });

  it("shows the chosen tab when the session has it, else its first", () => {
    expect(shownPanelTab(["session", "details", "files"], "files")).toBe("files");
    expect(shownPanelTab(["session", "details"], "files")).toBe("session");
    expect(shownPanelTab(["details", "screen"], "session")).toBe("details");
  });
});

const session = (overrides: Partial<Session> = {}): Session =>
  ({ state: "working", isClosed: false, isArchived: false, isStopped: false, isLanding: false, attention: null, waits: [], runId: "run-1", isBugMonitor: false, isDevAgent: false, ...overrides }) as Session;

describe("dockKindOf", () => {
  it("leads with what the session waits on, then a landing's end, then the next action, else the reply", () => {
    expect(dockKindOf(session(), { isAwaited: true, hasNext: true })).toBe("awaited");
    expect(dockKindOf(session({ isLanding: true, state: "job-done" }), { isAwaited: false, hasNext: true })).toBe("mergeDone");
    expect(dockKindOf(session({ isLanding: true, state: "working" }), { isAwaited: false, hasNext: false })).toBe("reply");
    expect(dockKindOf(session({ isLanding: true, state: "stopped" }), { isAwaited: false, hasNext: false })).toBe("reply");
    expect(dockKindOf(session({ state: "job-done" }), { isAwaited: false, hasNext: true })).toBe("next");
    expect(dockKindOf(session({ state: "turn-ended" }), { isAwaited: false, hasNext: false })).toBe("reply");
  });
});

describe("isEndOfThread", () => {
  const claude = (...texts: string[]) => ({ role: "claude" as const, parts: texts.map((text) => ({ kind: "text" as const, text })) });

  it("finds the awaited text at the end of Claude's last message, whatever its Markdown and line breaks", () => {
    expect(isEndOfThread("Autre chose, ou on valide ?", [claude("Fait.", "Status: prêt\n\n**Autre chose**, ou\non valide ?")])).toBe(true);
    expect(isEndOfThread("fix(a): b\n\nSpec: none", [claude("Je commite ?\n\n```\nfix(a): b\n\nSpec: none\n```\n")])).toBe(true);
  });

  it("finds a question the export cut at 200 characters", () => {
    const question = `${"Un long contexte, ".repeat(14)}on valide ?`;
    expect(isEndOfThread(question.slice(0, 200), [claude(`Fait.\n\n${question}`)])).toBe(true);
    expect(isEndOfThread(question.slice(0, 200), [claude(`${question}\n\nDis-moi.`)])).toBe(false);
  });

  it("is false when the thread ends otherwise, on the person's message, or holds none", () => {
    expect(isEndOfThread("On valide ?", [claude("On valide ? Dis-moi.")])).toBe(false);
    expect(isEndOfThread("On valide ?", [claude("On valide ?"), { ...claude("On valide ?"), role: "person" }])).toBe(false);
    expect(isEndOfThread("On valide ?", [])).toBe(false);
    expect(isEndOfThread(" ", [claude("Fait.")])).toBe(false);
  });
});

describe("wholeQuestion", () => {
  const claude = (text: string) => [{ role: "claude" as const, parts: [{ kind: "text" as const, text }] }];
  const question = `${"Un long contexte, ".repeat(14)}on valide ?`;

  it("gives a question the export cut as the thread ends on it", () => {
    expect(wholeQuestion(question.slice(0, 200), claude(`Fait.\n\n${question}`))).toBe(question);
  });

  it("keeps the export's text when it is whole or the thread ends otherwise", () => {
    expect(wholeQuestion("On valide ?", claude("Fait. On valide ?"))).toBe("On valide ?");
    expect(wholeQuestion(question.slice(0, 200), claude(`${question}\n\nDis-moi.`))).toBe(question.slice(0, 200));
    expect(wholeQuestion(question.slice(0, 200), [])).toBe(question.slice(0, 200));
  });
});

describe("waitKeyOf", () => {
  it("is empty while the session waits on nobody, and changes with each new wait", () => {
    expect(waitKeyOf(session())).toBe("");
    const asking = session({ state: "awaiting-answer", waits: [{ stamp: "a" }] as Session["waits"] });
    expect(waitKeyOf(asking)).not.toBe("");
    expect(waitKeyOf({ ...asking, waits: [{ stamp: "b" }] as Session["waits"] })).not.toBe(waitKeyOf(asking));
    expect(waitKeyOf({ ...asking, runId: "run-2" })).not.toBe(waitKeyOf(asking));
  });
});

describe("detailActionsOf", () => {
  const can = { resume: false, review: true, feedback: true, orchestrate: false, addSubSession: false, pin: true, isPhone: false };
  const base = { state: "working", canStop: true, canArchive: true, isArchived: false, isClosed: false, isStopped: false, origin: "cli", note: null, hasScreen: false, isLaunch: false, researchQuestion: null, guidedLaunch: null } as const;

  it("leads the menu with « Lancer un dev » on a research answered and not sent yet (FR-231)", () => {
    const research = { ...base, state: "job-done", researchQuestion: { id: "q1", developedAt: null } } as const;
    expect(detailActionsOf(research, can).more[0]).toEqual(["develop"]);
    expect(detailActionsOf(research, { ...can, isPhone: true }).more[0]).toEqual(["develop"]);
    expect(detailActionsOf({ ...research, canArchive: false, isArchived: true }, can).more[0]).toEqual(["develop"]);
    expect(detailActionsOf({ ...research, researchQuestion: { id: "q1", developedAt: "2026-01-01T00:00:00.000Z" } }, can).more.flat()).not.toContain("develop");
  });

  it("offers « Lancer une relecture guidée » after « Revue de code », disabled or not, never in the line (FR-245)", () => {
    for (const block of [null, "plugin_old"] as const) {
      const { line, more } = detailActionsOf({ ...base, state: "job-done", guidedLaunch: { block } }, { ...can, addSubSession: true });
      expect(more[1]).toEqual(["reportBug", "feedback", "codeReview", "guidedReview", "addSubSession"]);
      expect(line).not.toContain("guidedReview");
    }
    expect(detailActionsOf({ ...base, state: "job-done", guidedLaunch: { block: null } }, { ...can, review: false, feedback: false }).more[1]).toEqual(["guidedReview"]);
  });

  it("keeps « Arrêter » and « Archiver » in the line while it runs, the rest in the menu, « Ouvrir dans Claude Code » first", () => {
    expect(detailActionsOf(base, can)).toEqual({
      line: ["stop", "archive"],
      more: [["open", "rename", "pin"], ["reportBug", "feedback", "codeReview"], ["copyId", "copyResume"], ["stopArchive"]],
    });
  });

  it("moves « Arrêter » to the menu once the turn ended, and « Effacer la note » shows only with a note", () => {
    const { line, more } = detailActionsOf({ ...base, state: "turn-ended", note: "à revoir", hasScreen: true }, can);
    expect(line).toEqual(["archive"]);
    expect(more).toEqual([["open", "rename", "pin"], ["reportBug", "feedback", "codeReview"], ["copyId", "copyResume", "showScreen", "stop"], ["clearNote", "stopArchive"]]);
  });

  it("offers « Reprendre » in the line and « Désarchiver » on an archived session", () => {
    expect(detailActionsOf({ ...base, state: "stopped", isStopped: true, canStop: false }, { ...can, resume: true }).line).toEqual(["resume", "archive"]);
    expect(detailActionsOf({ ...base, state: "job-done", canStop: false, canArchive: false, isArchived: true }, can).line).toEqual(["unarchive"]);
  });

  it("gives « Reprendre » the place of « Arrêter », kept in the menu, on a stopped session that can still be stopped", () => {
    const stopped = { ...base, state: "stopped", isStopped: true } as const;
    for (const isPhone of [false, true]) {
      const { line, more } = detailActionsOf(stopped, { ...can, resume: true, isPhone });
      expect(line).toEqual(isPhone ? ["resume"] : ["resume", "archive"]);
      expect(more).toContainEqual(["copyId", "copyResume", "stop"]);
    }
    const { line, more } = detailActionsOf(stopped, can);
    expect(line).toEqual(["stop", "archive"]);
    expect(more.flat()).not.toContain("stop");
  });

  it("puts « Archiver » or « Désarchiver » in the menu's first group on a phone, out of the line", () => {
    const { line, more } = detailActionsOf(base, { ...can, isPhone: true });
    expect(line).toEqual(["stop"]);
    expect(more[0]).toEqual(["open", "rename", "pin", "archive"]);
    expect(detailActionsOf({ ...base, state: "job-done", canStop: false, canArchive: false, isArchived: true }, { ...can, isPhone: true })).toMatchObject({ line: [], more: [["open", "rename", "pin", "unarchive"], ["reportBug", "feedback", "codeReview"], ["copyId", "copyResume"]] });
  });

  it("leaves the pin out for a session always pinned", () => {
    expect(detailActionsOf(base, { ...can, pin: false }).more[0]).toEqual(["open", "rename"]);
  });

  it("gives a launch not seen yet « Arrêter » alone", () => {
    expect(detailActionsOf({ ...base, isLaunch: true }, can)).toEqual({ line: ["stop"], more: [] });
  });
});
