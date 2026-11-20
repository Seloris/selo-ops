/// <reference types="node" />
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, defaultInitials, isLowContrast, LOGO_PALETTE, logoOf, savedOf, textOf } from "./projectLogo.ts";

describe("defaultInitials", () => {
  it.each([
    ["selo-ops", "SO"],
    ["webapp-factory", "WF"],
    ["ledger api", "LA"],
    ["a-b-c", "AB"],
    ["todo", "TO"],
    ["x", "X"],
    ["-weird--name-", "WN"],
  ])("gives %s → %s", (name, initials) => {
    // Act / Assert
    expect(defaultInitials(name)).toBe(initials);
  });
});

describe("logoOf", () => {
  it("draws the default logo from the name, the same colour at each call", () => {
    // Act
    const first = logoOf("selo-ops", undefined);
    const again = logoOf("selo-ops", undefined);

    // Assert
    expect(first).toEqual(again);
    expect(first.initials).toBe("SO");
    expect(LOGO_PALETTE).toContain(first.background);
  });

  it("spreads names over the palette", () => {
    // Act
    const colours = new Set(["selo-ops", "webapp-factory", "ledger-api", "harbor-mobile", "atelier-web", "notes", "weather-cli", "todo"].map((n) => logoOf(n, undefined).background));

    // Assert
    expect(colours.size).toBeGreaterThan(3);
  });

  it("takes the saved logo, « Auto » text picked by contrast", () => {
    // Act
    const logo = logoOf("selo-ops", { initials: "S", background: "#fde68a", foreground: null });

    // Assert
    expect(logo).toEqual({ initials: "S", background: "#fde68a", foreground: "#000000" });
  });

  it("keeps a custom text colour, even one that contrasts poorly", () => {
    // Act / Assert
    expect(logoOf("selo-ops", { initials: "S", background: "#0f766e", foreground: "#0f766f" }).foreground).toBe("#0f766f");
  });
});

describe("contrast", () => {
  it("measures WCAG ratios", () => {
    // Act / Assert
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  it("picks white on dark backgrounds and black on light ones", () => {
    // Act / Assert
    expect(textOf("#334155")).toBe("#ffffff");
    expect(textOf("#e2e8f0")).toBe("#000000");
  });
});

describe("the editor's rules", () => {
  it("saves a draft back to the default logo as none, any other as itself", () => {
    // Arrange
    const fallback = logoOf("selo-ops", undefined);
    const draft = { initials: fallback.initials, background: fallback.background.toUpperCase(), foreground: null };

    // Act / Assert
    expect(savedOf("selo-ops", draft)).toBeNull();
    expect(savedOf("selo-ops", { ...draft, initials: "S" })).toEqual({ ...draft, initials: "S" });
    expect(savedOf("selo-ops", { ...draft, foreground: "#ffffff" })).not.toBeNull();
  });

  it("warns of a custom text that contrasts poorly, never of « Auto »", () => {
    // Act / Assert
    expect(isLowContrast({ initials: "S", background: "#0f766e", foreground: "#0f766f" })).toBe(true);
    expect(isLowContrast({ initials: "S", background: "#0f766e", foreground: "#ffffff" })).toBe(false);
    expect(isLowContrast({ initials: "S", background: "#777777", foreground: null })).toBe(false);
  });
});

describe("the identity palette", () => {
  it("holds the --logo-1 to --logo-8 tokens of overrides.css, in order", () => {
    // Arrange (Vitest serves a CSS file as an empty module, so it is read from disk)
    const css = readFileSync(new URL("../../../shared/ui/theme/overrides.css", import.meta.url), "utf8");

    // Act
    const tokens = [...css.matchAll(/--logo-(\d): (#[0-9a-f]{6});/g)].map((m) => [Number(m[1]), m[2]] as const);

    // Assert
    expect(tokens).toEqual(LOGO_PALETTE.map((hex, i) => [i + 1, hex]));
  });
});
