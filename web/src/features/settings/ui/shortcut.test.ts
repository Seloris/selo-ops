import { describe, expect, it } from "vitest";
import { comboOf, DEFAULT_DASHBOARD_SHORTCUT, DEFAULT_SHORTCUT, refusalOf, shortcutOf, shortcutParts } from "./shortcut.ts";

const key = (k: string, mods: Partial<Record<"ctrlKey" | "altKey" | "shiftKey" | "metaKey", boolean>> = {}) => ({ key: k, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

describe("comboOf", () => {
  it("names the modifiers in a fixed order, then the key", () => {
    expect(comboOf(key("Tab", { ctrlKey: true }))).toBe("Ctrl+Tab");
    expect(comboOf(key("s", { shiftKey: true, altKey: true }))).toBe("Alt+Shift+S");
    expect(comboOf(key("k", { metaKey: true, ctrlKey: true }))).toBe("Ctrl+Meta+K");
  });

  it("names the space and the plus keys", () => {
    expect(comboOf(key(" ", { ctrlKey: true }))).toBe("Ctrl+Space");
    expect(comboOf(key("+", { altKey: true }))).toBe("Alt+Plus");
  });

  it("waits while only a modifier is down", () => {
    expect(comboOf(key("Control", { ctrlKey: true }))).toBeNull();
    expect(comboOf(key("Shift", { shiftKey: true }))).toBeNull();
    expect(comboOf(key("Dead"))).toBeNull();
  });
});

describe("refusalOf", () => {
  it("accepts a key with Ctrl, Alt or Meta", () => {
    expect(refusalOf("Ctrl+Tab")).toBeNull();
    expect(refusalOf("Alt+Shift+S")).toBeNull();
    expect(refusalOf("Meta+K")).toBeNull();
  });

  it("refuses a key alone, or with Shift alone", () => {
    expect(refusalOf("Tab")).toBe("bare");
    expect(refusalOf("Shift+S")).toBe("bare");
  });

  it("refuses the keys Selo Ops already takes, whatever the modifiers", () => {
    for (const combo of ["Ctrl+/", "Alt+Z", "Ctrl+Escape", "Ctrl+Shift+Enter"]) expect(refusalOf(combo)).toBe("taken");
  });

  it("refuses the other shortcut's combination (`settings` BR-16)", () => {
    expect(refusalOf("Ctrl+Tab", "Ctrl+Tab")).toBe("same");
    expect(refusalOf("Ctrl+D", "Ctrl+Tab")).toBeNull();
  });
});

describe("shortcutOf", () => {
  it("reads a combination never set as its default, Ctrl+Tab unless given", () => {
    expect(shortcutOf(null)).toBe(DEFAULT_SHORTCUT);
    expect(shortcutOf(undefined)).toBe("Ctrl+Tab");
    expect(shortcutOf("Alt+S")).toBe("Alt+S");
    expect(shortcutOf(null, DEFAULT_DASHBOARD_SHORTCUT)).toBe("Ctrl+D");
    expect(shortcutOf("Alt+S", DEFAULT_DASHBOARD_SHORTCUT)).toBe("Alt+S");
  });
});

describe("shortcutParts", () => {
  it("shows each part in French", () => {
    expect(shortcutParts("Ctrl+Tab")).toEqual(["Ctrl", "Tab"]);
    expect(shortcutParts("Alt+Shift+Meta+Space")).toEqual(["Alt", "Maj", "Méta", "Espace"]);
    expect(shortcutParts("Alt+Plus")).toEqual(["Alt", "+"]);
  });
});
