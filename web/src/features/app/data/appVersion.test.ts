import { describe, expect, it } from "vitest";
import { shownVersions } from "./appVersion.ts";

describe("shownVersions", () => {
  it("shows the API's version alone when the interface was built with the same", () => {
    // Act
    const shown = shownVersions("0.5", "0.5");

    // Assert
    expect(shown).toEqual({ version: "0.5", built: null });
  });

  it("shows the interface's version beside the API's when they differ", () => {
    // Act
    const shown = shownVersions("0.5", "0.2");

    // Assert
    expect(shown).toEqual({ version: "0.5", built: "0.2" });
  });

  it("falls back to the interface's version while the API has not answered or has none", () => {
    // Act
    const pending = shownVersions(undefined, "0.4");
    const none = shownVersions(null, "0.4");

    // Assert
    expect(pending).toEqual({ version: "0.4", built: null });
    expect(none).toEqual({ version: "0.4", built: null });
  });
});
