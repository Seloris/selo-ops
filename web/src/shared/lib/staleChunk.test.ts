import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isMissingChunk, onStaleChunk } from "./staleChunk.ts";

describe("isMissingChunk", () => {
  it.each([
    "Failed to fetch dynamically imported module: http://localhost:3900/assets/StatsPage-x.js",
    "error loading dynamically imported module: http://localhost:3900/assets/StatsPage-x.js",
    "Importing a module script failed.",
    "Unable to preload CSS for /assets/StatsPage-x.css",
  ])("knows a page's missing file in each browser's words (%s)", (message) => {
    expect(isMissingChunk(new TypeError(message))).toBe(true);
  });

  it.each([new TypeError("Cannot read properties of undefined (reading 'id')"), { status: 404 }, "boom", null, undefined])("takes no other failure for one (%s)", (error) => {
    expect(isMissingChunk(error)).toBe(false);
  });
});

describe("onStaleChunk", () => {
  const kept = new Map<string, string>();
  const reload = vi.fn();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };

  beforeEach(() => {
    kept.clear();
    reload.mockClear();
    vi.stubGlobal("window", { sessionStorage: storage, location: { reload } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reloads the page once, a chunk still missing after it left to its error", () => {
    onStaleChunk(1_000_000);
    onStaleChunk(1_005_000);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads again for a later rebuild", () => {
    onStaleChunk(1_000_000);
    onStaleChunk(1_060_000);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("never reloads when nothing can remember it did", () => {
    vi.stubGlobal("window", { sessionStorage: { ...storage, setItem: () => { throw new Error("blocked"); } }, location: { reload } });

    onStaleChunk(1_000_000);

    expect(reload).not.toHaveBeenCalled();
  });
});
