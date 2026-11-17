import { describe, expect, it } from "vitest";
import { DEFAULT_LIST_COLUMN, DEFAULT_SIDE_COLUMN, GRIPS_WIDTH, MIN_CENTRE_COLUMN, MIN_LIST_COLUMN, MIN_LIST_WIDTH, MIN_PANEL_WIDTH, MIN_SIDE_COLUMN, clampColumns, clampPanelWidth, parsePanelWidth } from "./panelWidth.ts";

describe("clampPanelWidth", () => {
  it("keeps a width that leaves room for both sides", () => {
    expect(clampPanelWidth(600, 1600)).toBe(600);
  });

  it("never goes below the detail's minimum", () => {
    expect(clampPanelWidth(100, 1600)).toBe(MIN_PANEL_WIDTH);
  });

  it("leaves the list its minimum", () => {
    expect(clampPanelWidth(1500, 1600)).toBe(1600 - MIN_LIST_WIDTH);
  });

  it("prefers the detail's minimum when the window is too narrow for both", () => {
    expect(clampPanelWidth(500, 700)).toBe(MIN_PANEL_WIDTH);
  });

  it("rounds to whole pixels", () => {
    expect(clampPanelWidth(612.6, 1600)).toBe(613);
  });
});

describe("parsePanelWidth", () => {
  it("reads a stored number", () => {
    expect(parsePanelWidth(640)).toBe(640);
  });

  it("drops anything else", () => {
    expect(parsePanelWidth("640")).toBeNull();
    expect(parsePanelWidth(Number.NaN)).toBeNull();
    expect(parsePanelWidth(undefined)).toBeNull();
    expect(parsePanelWidth(-5)).toBeNull();
  });
});

describe("clampColumns", () => {
  it("keeps widths that leave the centre its minimum", () => {
    expect(clampColumns(DEFAULT_LIST_COLUMN, DEFAULT_SIDE_COLUMN, 1280)).toEqual({ list: 284, side: 420 });
  });

  it("never goes below each column's minimum", () => {
    expect(clampColumns(100, 100, 1600)).toEqual({ list: MIN_LIST_COLUMN, side: MIN_SIDE_COLUMN });
  });

  it("gives way to the centre's minimum, the panel first", () => {
    expect(clampColumns(284, 900, 1280)).toEqual({ list: 284, side: 1280 - GRIPS_WIDTH - MIN_CENTRE_COLUMN - 284 });
    expect(clampColumns(900, 320, 1280)).toEqual({ list: 1280 - GRIPS_WIDTH - MIN_CENTRE_COLUMN - MIN_SIDE_COLUMN, side: 320 });
  });

  it("keeps the minima when the window is too narrow for all three", () => {
    expect(clampColumns(284, 420, 800)).toEqual({ list: MIN_LIST_COLUMN, side: MIN_SIDE_COLUMN });
  });
});
