import { describe, expect, it } from "vitest";
import type { SeloSettings } from "../../settings/ui/settingsForm.ts";
import { bugAnalysisBlock, bugAnalysisBlockText, bugAnalysisErrorText, hasBugAnalysis } from "./bugAnalysis.ts";

const session = { isBugMonitor: false, isOutsideSelo: false, flow: "fastlane" };
const settings = (cliLaunch: boolean, bugMonitor: boolean) => ({ seloOps: { cliLaunch, bugMonitor } }) as SeloSettings;

describe("hasBugAnalysis", () => {
  it("is on a session of the export", () => {
    expect(hasBugAnalysis(session)).toBe(true);
  });

  it("is not on the bug monitor, a launch not seen yet, nor a session outside selo", () => {
    expect(hasBugAnalysis({ ...session, isBugMonitor: true })).toBe(false);
    expect(hasBugAnalysis({ ...session, flow: "launch" })).toBe(false);
    expect(hasBugAnalysis({ ...session, isOutsideSelo: true })).toBe(false);
  });
});

describe("bugAnalysisBlock", () => {
  it("is free while both switches are on", () => {
    expect(bugAnalysisBlock(settings(true, true), false)).toBeNull();
  });

  it("says the CLI mode first, then « Moniteur de bugs »", () => {
    expect(bugAnalysisBlock(settings(false, false), false)).toBe("cliOff");
    expect(bugAnalysisBlock(settings(false, true), false)).toBe("cliOff");
    expect(bugAnalysisBlock(settings(true, false), false)).toBe("monitorOff");
  });

  it("gives FR-60's reason while the settings cannot be read, and stays disabled while they load", () => {
    expect(bugAnalysisBlock(undefined, true)).toBe("apiDown");
    expect(bugAnalysisBlock(undefined, false)).toBe("cliOff");
    expect(bugAnalysisBlock(settings(true, true), true)).toBeNull();
  });

  it("says each reason in the page's words", () => {
    expect(bugAnalysisBlockText("apiDown")).toBe("API injoignable : les réglages n’ont pas pu être lus");
    expect(bugAnalysisBlockText("cliOff")).toBe("Active le mode CLI dans Réglages");
    expect(bugAnalysisBlockText("monitorOff")).toBe("Active « Moniteur de bugs » dans Réglages");
  });
});

describe("bugAnalysisErrorText", () => {
  it("says a refusal in the page's words", () => {
    expect(bugAnalysisErrorText("bug_monitor_off", "« Moniteur de bugs » is off")).toBe("Active « Moniteur de bugs » dans Réglages");
    expect(bugAnalysisErrorText("cli_launch_off", "")).toBe("Active le mode CLI dans Réglages");
    expect(bugAnalysisErrorText("is_bug_monitor", "")).toBe("Le moniteur de bugs ne s’analyse pas lui-même.");
    expect(bugAnalysisErrorText("not_found", "")).toBe("Cette session n’est plus dans la liste.");
  });

  it("keeps any other failure's own words", () => {
    expect(bugAnalysisErrorText(null, "Failed to fetch")).toBe("Failed to fetch");
    expect(bugAnalysisErrorText("internal", "")).toBe("L’API ne répond pas.");
  });
});
