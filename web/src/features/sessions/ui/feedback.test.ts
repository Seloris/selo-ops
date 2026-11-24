import { describe, expect, it } from "vitest";
import type { Session } from "../data/sessionView.ts";
import { bugReportBlock, bugReportErrorText, bugReportToast, feedbackCommand, hasFeedback } from "./feedback.ts";

const session = { isBugMonitor: false, isOutsideSelo: false, flow: "fastlane" };

describe("hasFeedback", () => {
  it("is on a session of the export", () => {
    expect(hasFeedback(session)).toBe(true);
  });

  it("is not on the bug monitor, a launch not seen yet, nor a session outside selo", () => {
    expect(hasFeedback({ ...session, isBugMonitor: true })).toBe(false);
    expect(hasFeedback({ ...session, flow: "launch" })).toBe(false);
    expect(hasFeedback({ ...session, isOutsideSelo: true })).toBe(false);
  });
});

describe("bugReportBlock (sessions-live FR-99)", () => {
  it("is open on a session a project holds, the CLI mode on", () => {
    expect(bugReportBlock(null, { name: "harbor" })).toBeNull();
  });

  it("says the CLI mode's or the settings' reason first", () => {
    expect(bugReportBlock("Active le mode CLI dans Réglages", null)).toBe("Active le mode CLI dans Réglages");
  });

  it("says a session no project holds has no project to name", () => {
    expect(bugReportBlock(null, null)).toBe("Session hors projet : le ticket ne pourrait nommer aucun projet");
  });

  it("is disabled with no reason while the projects are not read yet", () => {
    expect(bugReportBlock(null, undefined)).toBe("");
  });
});

describe("bugReportToast", () => {
  it("names Selo Ops' board, where every bug ticket goes", () => {
    expect(bugReportToast()).toBe("Analyse du bug lancée : le ticket arrivera dans le Tableau de Selo Ops");
  });
});

describe("feedbackCommand (sessions-live FR-147)", () => {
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

describe("bugReportErrorText", () => {
  it("says a refusal in the page's words", () => {
    expect(bugReportErrorText("cli_launch_off", "")).toBe("Active le mode CLI dans Réglages");
    expect(bugReportErrorText("is_bug_monitor", "")).toBe("Le moniteur de bugs ne s’analyse pas lui-même.");
    expect(bugReportErrorText("not_found", "")).toBe("Cette session n’est plus dans la liste.");
    expect(bugReportErrorText("session_outside_project", "")).toBe("Session hors projet : le ticket ne pourrait nommer aucun projet");
    expect(bugReportErrorText("agent_unnamed", "")).toBe("Claude Code n’a pas nommé la recherche qu’il démarrait : réessaie dans un instant");
    expect(bugReportErrorText("selo_ops_unknown", "")).toBe("Selo Ops n’est pas dans l’export : pas de Tableau où créer le ticket");
  });

  it("says a failed start of the research as a launch does", () => {
    expect(bugReportErrorText("claude_not_found", "")).toBe("Claude Code est introuvable sur cette machine.");
    expect(bugReportErrorText("launch_timeout", "")).toBe("Claude Code n’a pas répondu en 30 s : la session n’est pas lancée.");
    expect(bugReportErrorText("launch_failed", "spawn EPERM")).toBe("Claude Code n’a pas pu démarrer la session. spawn EPERM");
  });

  it("keeps any other failure's own words", () => {
    expect(bugReportErrorText(null, "Failed to fetch")).toBe("Failed to fetch");
    expect(bugReportErrorText("internal", "")).toBe("L’API ne répond pas.");
  });
});
