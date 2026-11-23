import { describe, expect, it } from "vitest";
import { t } from "../../../shared/lib/i18n/index.ts";
import type { Agent, Session } from "../data/sessionView.ts";
import { bugAnalysisErrorText, feedbackCommand, hasBugAnalysis, missingDevAgentOf, noDevAgentText } from "./bugAnalysis.ts";

const session = { isBugMonitor: false, isOutsideSelo: false, flow: "fastlane" };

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

describe("missingDevAgentOf", () => {
  const agent = (overrides: Partial<Agent> = {}): Agent => ({ projectId: "selo-ops", targetId: "C--code-selo-ops", kind: "devAgent", sessionId: null, isEnabled: true, model: "default", pendingProposals: 0, lastRecette: null, ...overrides });

  it("finds Selo Ops' own dev agent while it has no session, whatever the other agents", () => {
    expect(missingDevAgentOf("C--code-selo-ops", [agent({ kind: "bugMonitor" }), agent()])).toMatchObject({ kind: "devAgent", projectId: "selo-ops" });
    expect(missingDevAgentOf("C--code-selo-ops", [agent({ sessionId: "dev-1" }), agent({ targetId: "other" })])).toBeNull();
  });

  it("blocks nothing while Selo Ops' project or its row is unknown: the API says why", () => {
    expect(missingDevAgentOf(null, [agent()])).toBeNull();
    expect(missingDevAgentOf("C--code-selo-ops", [])).toBeNull();
  });

  it("names the dev agent to start", () => {
    expect(noDevAgentText("selo-ops")).toBe("Démarre l’agent dev de Selo Ops (selo-ops/dev dans Sessions live) pour lui confier un bug");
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
    expect(bugAnalysisErrorText("is_bug_monitor", "", "x")).toBe("Le moniteur de bugs ne s’analyse pas lui-même.");
    expect(bugAnalysisErrorText("not_found", "", "x")).toBe("Cette session n’est plus dans la liste.");
    expect(bugAnalysisErrorText("checkout_not_found", "", "x")).toBe("Le dépôt de Selo Ops n’est dans aucun projet : le bug ne peut pas être confié à son agent dev.");
    expect(bugAnalysisErrorText("no_dev_agent", "The project has no dev agent", "Démarre l’agent dev")).toBe("Démarre l’agent dev");
  });

  it("holds the texts of a « Bug » send", () => {
    expect(t("sessions.bugAnalysis.hint")).toBe("L’agent dev de Selo Ops reçoit cette session et ton retour : il cherche le bug et lance sa correction.");
    expect(t("sessions.bugAnalysis.send")).toBe("Confier à l’agent dev");
    expect(t("sessions.bugAnalysis.sent")).toBe("Retour confié à l’agent dev : il lance la correction");
  });

  it("keeps any other failure's own words", () => {
    expect(bugAnalysisErrorText(null, "Failed to fetch", "x")).toBe("Failed to fetch");
    expect(bugAnalysisErrorText("internal", "", "x")).toBe("L’API ne répond pas.");
  });
});
