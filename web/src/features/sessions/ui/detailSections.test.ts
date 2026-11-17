import { describe, expect, it } from "vitest";
import { parseFoldedSections, toggleSection, type FoldedSections, panelTabsOf, parsePanelTab, shownPanelTab } from "./detailSections.ts";

const DEFAULTS = { panel: ["trail", "screen"], fullscreen: [], version: 3 };

describe("parseFoldedSections", () => {
  it("keeps the known sections of each layout, once each", () => {
    expect(parseFoldedSections({ panel: ["usage", "agents", "usage"], fullscreen: ["usage"], version: 3 })).toEqual({ panel: ["usage", "agents"], fullscreen: ["usage"], version: 3 });
  });

  it("drops what is not a known section, the former « Conversation » and « Fichiers » among them", () => {
    expect(parseFoldedSections({ panel: ["usage", "files", "conversation", 3, null], fullscreen: [], version: 3 }).panel).toEqual(["usage"]);
  });

  it("folds the run's history and « Écran » in the usual view, nothing in full screen, by default", () => {
    expect(parseFoldedSections(undefined)).toEqual(DEFAULTS);
    expect(parseFoldedSections("files")).toEqual(DEFAULTS);
    expect(parseFoldedSections(["recap", "close"])).toEqual(DEFAULTS);
  });

  it("gives a set stored before the three columns the defaults", () => {
    expect(parseFoldedSections({ panel: ["trail", "files", "usage", "agents", "settings", "screen"], fullscreen: ["usage"], version: 2 })).toEqual(DEFAULTS);
  });

  it("keeps an empty list as nothing folded, and defaults a missing layout", () => {
    expect(parseFoldedSections({ panel: [], version: 3 })).toEqual({ panel: [], fullscreen: [], version: 3 });
    expect(parseFoldedSections({ fullscreen: ["usage"], version: 3 })).toEqual({ panel: DEFAULTS.panel, fullscreen: ["usage"], version: 3 });
  });
});

describe("toggleSection", () => {
  const folded: FoldedSections = { panel: ["usage"], fullscreen: [], version: 3 };

  it("folds an open section of one layout only", () => {
    expect(toggleSection(folded, "panel", "agents")).toEqual({ panel: ["usage", "agents"], fullscreen: [], version: 3 });
    expect(toggleSection(folded, "fullscreen", "agents")).toEqual({ panel: ["usage"], fullscreen: ["agents"], version: 3 });
  });

  it("opens a folded section", () => {
    expect(toggleSection(folded, "panel", "usage")).toEqual({ panel: [], fullscreen: [], version: 3 });
  });
});

describe("panel tabs", () => {
  it("reads a stored tab, « Conversation » the first time", () => {
    expect(parsePanelTab("files")).toBe("files");
    expect(parsePanelTab("details")).toBe("details");
    expect(parsePanelTab(undefined)).toBe("conversation");
    expect(parsePanelTab("screen")).toBe("conversation");
  });

  it("leaves « Fichiers » out outside selo, and keeps « Détails » alone for a launch", () => {
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: false })).toEqual(["details", "files", "conversation"]);
    expect(panelTabsOf({ isOutsideSelo: true, isLaunch: false })).toEqual(["details", "conversation"]);
    expect(panelTabsOf({ isOutsideSelo: false, isLaunch: true })).toEqual(["details"]);
  });

  it("shows the chosen tab when the session has it, else « Conversation », else « Détails »", () => {
    expect(shownPanelTab(["details", "files", "conversation"], "files")).toBe("files");
    expect(shownPanelTab(["details", "conversation"], "files")).toBe("conversation");
    expect(shownPanelTab(["details"], "conversation")).toBe("details");
  });
});
