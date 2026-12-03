import { describe, expect, it } from "vitest";
import { devLaunchFlags, devLaunchOf, EMPTY_DEV_LAUNCH, heldModelReason, type DevLaunchDefaults } from "./devLaunch.ts";

const defaults: DevLaunchDefaults = { model: "opus", claudeCodeModel: null, isSingleCommit: false, isFastlaneForced: false };

describe("devLaunchOf (workbench FR-53)", () => {
  it("sends nothing while every choice is untouched or equal to its default", () => {
    expect(devLaunchOf(EMPTY_DEV_LAUNCH, defaults)).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "opus" }, defaults)).toBeUndefined();
  });

  it("sends each choice changed, « Selon Claude Code » as null", () => {
    expect(devLaunchOf({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true }, defaults)).toEqual({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true });
  });

  it("sends no single commit the setting already asks, and no blueprint while the fastlane is forced", () => {
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, singleCommit: true }, { ...defaults, isSingleCommit: true })).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "blueprint" }, { ...defaults, isFastlaneForced: true })).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "fastlane" }, { ...defaults, isFastlaneForced: true })).toEqual({ lane: "fastlane" });
  });
});

describe("devLaunchFlags", () => {
  it("gives the options in pilot's order", () => {
    expect(devLaunchFlags({ grill: true, noBrowser: true, singleCommit: true, lane: "fastlane", mockup: true, model: "haiku" })).toEqual(["--mockup", "--fastlane", "--single-commit", "--no-browser", "--questions business"]);
    expect(devLaunchFlags(undefined)).toEqual([]);
    // `dev-agent` BR-12: the checkout is no pilot option.
    expect(devLaunchFlags({ checkout: true })).toEqual([]);
  });
});

describe("the place of an « Action suivante » (sessions-live FR-149)", () => {
  it("holds « Modèle » while « Dans cette session » is chosen, and sends no model there", () => {
    expect(heldModelReason("here")).toBe("La session garde son modèle");
    expect(heldModelReason("new")).toBeNull();
    expect(heldModelReason(undefined)).toBeNull();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "haiku", noBrowser: true }, defaults, "here")).toEqual({ noBrowser: true });
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "haiku" }, defaults, "new")).toEqual({ model: "haiku" });
  });
});
