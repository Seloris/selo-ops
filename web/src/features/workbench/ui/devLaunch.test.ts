import { describe, expect, it } from "vitest";
import { devLaunchFlags, devLaunchOf, EMPTY_DEV_LAUNCH, type DevLaunchDefaults } from "./devLaunch.ts";

const defaults: DevLaunchDefaults = { model: "opus", claudeCodeModel: null, isSingleCommit: false, isFastlaneForced: false };

describe("devLaunchOf (workbench FR-53)", () => {
  it("sends nothing while every choice is untouched or equal to its default", () => {
    expect(devLaunchOf(EMPTY_DEV_LAUNCH, defaults)).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "opus" }, defaults)).toBeUndefined();
  });

  it("sends each choice changed, « Selon Claude Code » as null", () => {
    expect(devLaunchOf({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true }, defaults)).toEqual({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true });
  });

  it("sends no single commit the setting already asks, and no blueprint while the fastlane is forced", () => {
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, singleCommit: true }, { ...defaults, isSingleCommit: true })).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "blueprint" }, { ...defaults, isFastlaneForced: true })).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "fastlane" }, { ...defaults, isFastlaneForced: true })).toEqual({ lane: "fastlane" });
  });
});

describe("devLaunchFlags", () => {
  it("gives the options in pilot's order", () => {
    expect(devLaunchFlags({ noBrowser: true, singleCommit: true, lane: "fastlane", mockup: true, model: "haiku" })).toEqual(["--mockup", "--fastlane", "--single-commit", "--no-browser"]);
    expect(devLaunchFlags(undefined)).toEqual([]);
  });
});
