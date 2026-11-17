import { describe, expect, it } from "vitest";
import { t } from "../../../shared/lib/i18n/index.ts";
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
    expect(bugAnalysisErrorText("bug_monitor_not_started", "The bug monitor has not started yet")).toBe("Le moniteur de bugs n’a pas encore démarré : réessaie dans un instant");
    expect(bugAnalysisErrorText("checkout_not_found", "")).toBe("Le dépôt de Selo Ops n’est dans aucun projet : l’analyse ne peut pas y démarrer.");
  });

  it("says a failed start of the analysis session as « Autre »'s launch does", () => {
    expect(bugAnalysisErrorText("claude_not_found", "")).toBe("Claude Code est introuvable sur cette machine.");
    expect(bugAnalysisErrorText("launch_timeout", "")).toBe("Claude Code n’a pas répondu en 30 s : la session n’est pas lancée.");
    expect(bugAnalysisErrorText("launch_failed", "spawn EPERM")).toBe("Claude Code n’a pas pu démarrer la session. spawn EPERM");
  });

  it("holds the texts of a « Bug » send", () => {
    expect(t("sessions.bugAnalysis.hint")).toBe("Une session d’analyse démarre sous le moniteur de bugs : elle lira cette session et notera ses bugs dans « Bugs ».");
    expect(t("sessions.bugAnalysis.sent")).toBe("Analyse lancée sous le moniteur de bugs : ses bugs apparaîtront dans « Bugs »");
  });

  it("keeps any other failure's own words", () => {
    expect(bugAnalysisErrorText(null, "Failed to fetch")).toBe("Failed to fetch");
    expect(bugAnalysisErrorText("internal", "")).toBe("L’API ne répond pas.");
  });
});
