import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import type { SeloSettings } from "../../settings/ui/settingsForm.ts";
import { bugAnalysisErrorText, feedbackCommand, hasBugAnalysis, isBugMonitorOff } from "./bugAnalysis.ts";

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

describe("isBugMonitorOff", () => {
  it("is off until « Moniteur de bugs » reads on", () => {
    expect(isBugMonitorOff(settings(true, true))).toBe(false);
    expect(isBugMonitorOff(settings(true, false))).toBe(true);
    expect(isBugMonitorOff(undefined)).toBe(true);
  });
});

describe("feedbackCommand", () => {
  it("names the session first, then the person's text, so a text starting with a dash still starts no option", () => {
    expect(feedbackCommand({ id: "s-1", name: "Accueil", request: "Change the home", isRequestCut: false, isRequestImage: false } as Session, "- le bouton est trop petit")).toBe(
      "Retour sur la session s-1 (« Accueil ») :\n\n- le bouton est trop petit",
    );
  });

  it("falls back on the session's request when it has no name", () => {
    expect(feedbackCommand({ id: "s-2", name: null, request: "Add a filter", isRequestCut: true, isRequestImage: false } as Session, "Ajoute un tri")).toBe(
      "Retour sur la session s-2 (« Add a filter… ») :\n\nAjoute un tri",
    );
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
