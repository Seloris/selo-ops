import { describe, expect, it } from "vitest";
import { agentModelOf, effectiveModel, launchModelOf, modelFamilyOf, modelLabel, modelOptions, optionOf, pickedOrPreset, presetModelOptions, recapPreset } from "./launchModels.ts";

describe("modelFamilyOf", () => {
  it("names the family of a full id and of an alias", () => {
    expect(modelFamilyOf("claude-opus-4-1-20250805")).toBe("Opus");
    expect(modelFamilyOf("claude-sonnet-4-5")).toBe("Sonnet");
    expect(modelFamilyOf("claude-3-5-haiku-20241022")).toBe("Haiku");
    expect(modelFamilyOf("fable")).toBe("Fable");
    expect(modelFamilyOf("opus[1m]")).toBe("Opus");
  });

  it("names none for no model or another family", () => {
    expect(modelFamilyOf(null)).toBeNull();
    expect(modelFamilyOf("gpt-5")).toBeNull();
    expect(modelFamilyOf("<synthetic>")).toBeNull();
  });
});

describe("the model choices", () => {
  it("reads « Selon Claude Code » as null and back, « default » for an agent alone", () => {
    expect(launchModelOf(optionOf(null))).toBeNull();
    expect(launchModelOf("sonnet")).toBe("sonnet");
    expect(agentModelOf("default")).toBe("default");
    expect(launchModelOf("default")).toBeNull();
  });

  it("gives « default » the general model", () => {
    expect(effectiveModel("default", "haiku")).toBe("haiku");
    expect(effectiveModel(null, "haiku")).toBeNull();
    expect(effectiveModel("fable", "haiku")).toBe("fable");
  });

  it("names Claude Code's own model in « Selon Claude Code » when its file holds one", () => {
    expect(modelLabel(null, null)).toBe("Selon Claude Code");
    expect(modelLabel(null, "sonnet")).toBe("Selon Claude Code (sonnet)");
    expect(modelLabel("opus", "sonnet")).toBe("Opus");
  });

  it("offers the four models then « Selon Claude Code », « Par défaut » first for an agent", () => {
    expect(modelOptions(null).map((o) => o.label)).toEqual(["Opus", "Sonnet", "Haiku", "Fable", "Selon Claude Code"]);
    expect(modelOptions(null, "sonnet")[0]).toEqual({ value: "default", label: "Par défaut (Sonnet)" });
  });

  it("presets the recap per kind, « Modèle des orchestrateurs » for an orchestrator, « default » following the general", () => {
    const models = { sessionModel: "sonnet" as const, orchestratorModel: "haiku" as const, claudeCodeModel: null };
    expect(recapPreset(models, false)).toBe("sonnet");
    expect(recapPreset(models, true)).toBe("haiku");
    expect(recapPreset({ ...models, orchestratorModel: "default" }, true)).toBe("sonnet");
    expect(recapPreset(undefined, true)).toBeUndefined();
  });

  it("sends the model picked, « Selon Claude Code » as null, else the preset, none while unread", () => {
    expect(pickedOrPreset(undefined, "opus")).toBe("opus");
    expect(pickedOrPreset(null, "opus")).toBeNull();
    expect(pickedOrPreset("fable", "opus")).toBe("fable");
    expect(pickedOrPreset("fable", undefined)).toBeUndefined();
  });

  it("marks a launch's preset « par défaut »", () => {
    expect(presetModelOptions(null, "haiku").map((o) => o.label)).toEqual(["Opus", "Sonnet", "Haiku (par défaut)", "Fable", "Selon Claude Code"]);
    expect(presetModelOptions("opus", null).at(-1)).toEqual({ value: "claude-code", label: "Selon Claude Code (opus) (par défaut)" });
  });
});
