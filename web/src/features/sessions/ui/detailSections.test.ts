import { describe, expect, it } from "vitest";
import { parseFoldedSections, toggleSection, type FoldedSections } from "./detailSections.ts";

const DEFAULTS = { panel: ["trail", "files", "usage", "agents", "settings", "screen"], fullscreen: [], version: 2 };

describe("parseFoldedSections", () => {
  it("keeps the known sections of each layout, once each", () => {
    expect(parseFoldedSections({ panel: ["files", "agents", "files"], fullscreen: ["usage"], version: 2 })).toEqual({ panel: ["files", "agents"], fullscreen: ["usage"], version: 2 });
  });

  it("drops what is not a known section", () => {
    expect(parseFoldedSections({ panel: ["files", "nope", 3, null], fullscreen: [], version: 2 }).panel).toEqual(["files"]);
  });

  it("folds the technical sections and « Écran » in the panel, nothing in full screen, by default", () => {
    expect(parseFoldedSections(undefined)).toEqual(DEFAULTS);
    expect(parseFoldedSections("files")).toEqual(DEFAULTS);
  });

  it("reads the former single list as the defaults", () => {
    expect(parseFoldedSections(["recap", "close"])).toEqual(DEFAULTS);
  });

  it("keeps an empty list as nothing folded, and defaults a missing layout", () => {
    expect(parseFoldedSections({ panel: [], version: 2 })).toEqual({ panel: [], fullscreen: [], version: 2 });
    expect(parseFoldedSections({ fullscreen: ["usage"], version: 2 })).toEqual({ panel: DEFAULTS.panel, fullscreen: ["usage"], version: 2 });
  });

  it("folds « Écran » in a panel stored before it existed, and leaves the full screen as stored", () => {
    expect(parseFoldedSections({ panel: ["files"], fullscreen: [] })).toEqual({ panel: ["files", "screen"], fullscreen: [], version: 2 });
    expect(parseFoldedSections({ panel: [], fullscreen: ["usage"], version: 1 })).toEqual({ panel: ["screen"], fullscreen: ["usage"], version: 2 });
  });

  it("keeps « Écran » unfolded in a panel stored since", () => {
    expect(parseFoldedSections({ panel: ["files"], fullscreen: [], version: 2 }).panel).toEqual(["files"]);
  });
});

describe("toggleSection", () => {
  const folded: FoldedSections = { panel: ["files"], fullscreen: [], version: 2 };

  it("folds an open section of one layout only", () => {
    expect(toggleSection(folded, "panel", "agents")).toEqual({ panel: ["files", "agents"], fullscreen: [], version: 2 });
    expect(toggleSection(folded, "fullscreen", "agents")).toEqual({ panel: ["files"], fullscreen: ["agents"], version: 2 });
  });

  it("opens a folded section", () => {
    expect(toggleSection(folded, "panel", "files")).toEqual({ panel: [], fullscreen: [], version: 2 });
  });
});
