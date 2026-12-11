import { describe, expect, it } from "vitest";
import { devLaunchFlags, devLaunchOf, EMPTY_DEV_LAUNCH, heldModelReason, initialModeOf, isModeShut, orchestratorLaunchOf, type DevLaunchDefaults } from "./devLaunch.ts";

const defaults: DevLaunchDefaults = { model: "opus", claudeCodeModel: null, isSingleCommit: false };

describe("devLaunchOf (workbench FR-53)", () => {
  it("sends nothing while every choice is untouched or equal to its default", () => {
    expect(devLaunchOf(EMPTY_DEV_LAUNCH, defaults)).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "opus" }, defaults)).toBeUndefined();
  });

  it("sends each choice changed, « Selon Claude Code » as null", () => {
    expect(devLaunchOf({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true }, defaults)).toEqual({ lane: "blueprint", mockup: true, model: null, singleCommit: true, noBrowser: true, checkout: true, grill: true });
  });

  it("sends no single commit the setting already asks, and either lane the person picks (`settings` BR-15 retired)", () => {
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, singleCommit: true }, { ...defaults, isSingleCommit: true })).toBeUndefined();
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "blueprint" }, defaults)).toEqual({ lane: "blueprint" });
    expect(devLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "fastlane" }, defaults)).toEqual({ lane: "fastlane" });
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

describe("the launch mode (workbench FR-67)", () => {
  it("opens on « Agent dev », or on « Orchestrateur » while the project has no dev agent and it can start", () => {
    expect(initialModeOf(null, null)).toBe("dev");
    expect(initialModeOf(null, "Mode CLI désactivé")).toBe("dev");
    expect(initialModeOf("Pas d'agent dev", null)).toBe("orchestrator");
    expect(initialModeOf("Pas d'agent dev", "Mode CLI désactivé")).toBe("dev");
  });

  it("shuts the chevron with no dev agent only while no orchestrator can start either", () => {
    expect(isModeShut("Pas d'agent dev", null)).toBe(false);
    expect(isModeShut("Pas d'agent dev", "Mode CLI désactivé")).toBe(true);
    expect(isModeShut(null, "Mode CLI désactivé")).toBe(false);
    expect(isModeShut(null, null)).toBe(false);
  });

  it("sends an orchestrator its model alone, only when changed (`ticket` BR-24)", () => {
    expect(orchestratorLaunchOf(EMPTY_DEV_LAUNCH, defaults)).toBeUndefined();
    expect(orchestratorLaunchOf({ ...EMPTY_DEV_LAUNCH, model: "opus" }, defaults)).toBeUndefined();
    expect(orchestratorLaunchOf({ ...EMPTY_DEV_LAUNCH, lane: "blueprint", mockup: true, grill: true, checkout: true, model: "haiku" }, defaults)).toEqual({ model: "haiku" });
    expect(orchestratorLaunchOf({ ...EMPTY_DEV_LAUNCH, model: null }, defaults)).toEqual({ model: null });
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
