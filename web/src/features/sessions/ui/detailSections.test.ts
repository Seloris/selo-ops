import { describe, expect, it } from "vitest";
import { parseFoldedSections, toggleSection, type FoldedSections, panelTabsOf, parsePanelTab, shownPanelTab } from "./detailSections.ts";

const DEFAULTS = { panel: ["trail"], fullscreen: [], version: 5 };

describe("parseFoldedSections", () => {
  it("keeps the known sections of each layout, once each", () => {
    expect(parseFoldedSections({ panel: ["usage", "agents", "usage"], fullscreen: ["usage"], version: 5 })).toEqual({ panel: ["usage", "agents"], fullscreen: ["usage"], version: 5 });
  });

  it("drops what is not a known section, the former « Conversation », « Fichiers » and « Écran » among them", () => {
    expect(parseFoldedSections({ panel: ["usage", "files", "conversation", "screen", 3, null], fullscreen: ["screen"], version: 5 })).toEqual({ panel: ["usage"], fullscreen: [], version: 5 });
  });

  it("folds the run's history in the usual view, nothing in full screen, by default", () => {
    expect(parseFoldedSections(undefined)).toEqual(DEFAULTS);
    expect(parseFoldedSections("files")).toEqual(DEFAULTS);
    expect(parseFoldedSections(["recap", "close"])).toEqual(DEFAULTS);
  });

  it("gives a set stored before the three columns the defaults", () => {
    expect(parseFoldedSections({ panel: ["trail", "files", "usage", "agents", "settings", "screen"], fullscreen: ["usage"], version: 2 })).toEqual(DEFAULTS);
  });

  it("keeps a set stored with the worker's past runs or before them, the past runs dropped", () => {
    expect(parseFoldedSections({ panel: ["usage"], fullscreen: [], version: 3 })).toEqual({ panel: ["usage"], fullscreen: [], version: 5 });
    expect(parseFoldedSections({ panel: ["trail", "runs"], fullscreen: ["runs"], version: 4 })).toEqual({ panel: ["trail"], fullscreen: [], version: 5 });
  });

  it("keeps an empty list as nothing folded, and defaults a missing layout", () => {
    expect(parseFoldedSections({ panel: [], version: 5 })).toEqual({ panel: [], fullscreen: DEFAULTS.fullscreen, version: 5 });
    expect(parseFoldedSections({ fullscreen: ["usage"], version: 5 })).toEqual({ panel: DEFAULTS.panel, fullscreen: ["usage"], version: 5 });
  });
});

describe("toggleSection", () => {
  const folded: FoldedSections = { panel: ["usage"], fullscreen: [], version: 5 };

  it("folds an open section of one layout only", () => {
    expect(toggleSection(folded, "panel", "agents")).toEqual({ panel: ["usage", "agents"], fullscreen: [], version: 5 });
    expect(toggleSection(folded, "fullscreen", "agents")).toEqual({ panel: ["usage"], fullscreen: ["agents"], version: 5 });
  });

  it("opens a folded section", () => {
    expect(toggleSection(folded, "panel", "usage")).toEqual({ panel: [], fullscreen: [], version: 5 });
  });
});

describe("panel tabs", () => {
  it("reads a stored tab, « Conversation » the first time", () => {
    expect(parsePanelTab("files")).toBe("files");
    expect(parsePanelTab("details")).toBe("details");
    expect(parsePanelTab("screen")).toBe("screen");
    expect(parsePanelTab(undefined)).toBe("conversation");
    expect(parsePanelTab("trail")).toBe("conversation");
  });

  it("leaves « Fichiers » out outside selo, and keeps « Détails » alone for a launch", () => {
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: false, hasScreen: false })).toEqual(["details", "files", "conversation"]);
    expect(panelTabsOf({ isOutsideSelo: true, isLaunch: false, hasScreen: false })).toEqual(["details", "conversation"]);
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: true, hasScreen: false })).toEqual(["details"]);
  });

  it("adds « Écran » after « Conversation » for a session that has a screen, a launch too", () => {
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: false, hasScreen: true })).toEqual(["details", "files", "conversation", "screen"]);
    expect(panelTabsOf({ isOutsideSelo: true, isLaunch: false, hasScreen: true })).toEqual(["details", "conversation", "screen"]);
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: true, hasScreen: true })).toEqual(["details", "screen"]);
  });

  it("shows the chosen tab when the session has it, else « Conversation », else « Détails »", () => {
    expect(shownPanelTab(["details", "files", "conversation"], "files")).toBe("files");
    expect(shownPanelTab(["details", "conversation"], "files")).toBe("conversation");
    expect(shownPanelTab(["details"], "conversation")).toBe("details");
    expect(shownPanelTab(["details", "files", "conversation", "screen"], "screen")).toBe("screen");
    expect(shownPanelTab(["details", "files", "conversation"], "screen")).toBe("conversation");
  });
});
