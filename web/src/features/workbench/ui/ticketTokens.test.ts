import { describe, expect, it } from "vitest";
import { intakeTokensText } from "./ticketTokens.ts";

describe("intakeTokensText", () => {
  it("gives the analysis' four kinds summed, abbreviated, with each kind's exact count in the tooltip", () => {
    // Act
    const text = intakeTokensText({ input: 9, cacheRead: 12_480, cacheWrite: 3_215, output: 286 });

    // Assert
    // French typography: a narrow no-break space before the unit and between thousands.
    const n = " ";
    expect(text?.label).toBe(`Analyse auto : 16${n}k tokens`);
    expect(text?.hint).toBe(`15${n}990 tokens : Entrée 9 · Cache lu 12${n}480 · Cache écrit 3${n}215 · Sortie 286`);
  });

  it("gives nothing for a ticket with no automatic analysis", () => {
    expect(intakeTokensText(undefined)).toBeNull();
  });
});
