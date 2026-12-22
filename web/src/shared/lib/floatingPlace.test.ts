import { describe, expect, it } from "vitest";
import { floatingPlace, placeOver } from "./floatingPlace.ts";

const view = { width: 1200, height: 800 };
const anchorAt = (top: number, left: number, size = 30) => ({ top, bottom: top + size, left, right: left + size });

describe("floatingPlace", () => {
  it("opens under the anchor when the panel fits below", () => {
    expect(floatingPlace(anchorAt(100, 500), { width: 300, height: 200 }, view, "start")).toEqual({ top: 136, left: 500, maxHeight: 648, maxWidth: 1168 });
  });

  it("opens above the anchor when the room below is short and there is more above", () => {
    // Anchor bottom 730: 48 px below, 678 above.
    expect(floatingPlace(anchorAt(700, 500), { width: 300, height: 200 }, view, "start")).toEqual({ bottom: 106, left: 500, maxHeight: 678, maxWidth: 1168 });
  });

  it("stays below, its height capped, when below holds more room though the panel fits nowhere", () => {
    expect(floatingPlace(anchorAt(300, 500), { width: 300, height: 900 }, view, "start")).toEqual({ top: 336, left: 500, maxHeight: 448, maxWidth: 1168 });
  });

  it("caps an upward panel to the room above, anchored by its bottom so that it grows upwards", () => {
    expect(floatingPlace(anchorAt(500, 500), { width: 300, height: 900 }, view, "start")).toEqual({ bottom: 306, left: 500, maxHeight: 478, maxWidth: 1168 });
  });

  it("pushes an end-aligned panel back inside the left margin (#239: a « ⋯ » in the narrow list column)", () => {
    const anchor = { top: 250, bottom: 279, left: 229, right: 259 };
    expect(floatingPlace(anchor, { width: 300, height: 168 }, { width: 2048, height: 983 }, "end").left).toBe(16);
  });

  it("pushes a start-aligned panel back inside the right margin", () => {
    expect(floatingPlace(anchorAt(100, 1100), { width: 300, height: 200 }, view, "start").left).toBe(884);
  });

  it("puts a panel wider than the view on the left margin", () => {
    expect(floatingPlace(anchorAt(100, 600), { width: 1300, height: 200 }, view, "end").left).toBe(16);
  });

  it("keeps a least height and the view's width in a very small window", () => {
    expect(floatingPlace(anchorAt(10, 10, 20), { width: 300, height: 200 }, { width: 200, height: 160 }, "start")).toEqual({ top: 36, left: 16, maxHeight: 120, maxWidth: 168 });
  });

  it("never goes taller than the view, whatever the least height", () => {
    expect(floatingPlace(anchorAt(10, 10, 20), { width: 100, height: 200 }, { width: 400, height: 100 }, "start").maxHeight).toBe(68);
  });
});

describe("placeOver", () => {
  const anchor = { top: 700, bottom: 740, left: 100, right: 500 };

  it("opens over the anchor, as wide as it, though there is room below", () => {
    expect(placeOver({ ...anchor, top: 300, bottom: 340 }, { top: 0, bottom: 800, height: 800 })).toEqual({ bottom: 506, left: 100, width: 400, maxHeight: 278 });
  });

  it("keeps under the top of what an on-screen keyboard leaves visible", () => {
    expect(placeOver(anchor, { top: 400, bottom: 750, height: 800 })).toEqual({ bottom: 106, left: 100, width: 400, maxHeight: 278 });
  });

  it("opens under it when the room above is short and there is more below", () => {
    expect(placeOver({ ...anchor, top: 60, bottom: 100 }, { top: 0, bottom: 800, height: 800 })).toEqual({ top: 106, left: 100, width: 400, maxHeight: 678 });
  });
});
