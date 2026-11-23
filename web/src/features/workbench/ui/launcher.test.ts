import { describe, expect, it } from "vitest";
import type { Agent, Session } from "../../sessions/data/sessionView.ts";
import { devPresetOf, isAgentGreyed, LAUNCHER_KINDS, pickedAgentOf, researchPresetOf, voieOf } from "./launcher.ts";

const agent = (overrides: Partial<Agent> = {}): Agent => ({ projectId: "p", targetId: "p", kind: "devAgent", sessionId: "dev-1", isEnabled: true, model: "default", pendingProposals: 0, lastRecette: null, ...overrides });

describe("the launcher's agents (workbench FR-36)", () => {
  it("offers dev, researcher and qa-tester, never the bug monitor", () => {
    expect(LAUNCHER_KINDS).toEqual(["devAgent", "researcher", "qaTester"]);
  });

  it("picks dev the first time, then the agent picked last on the project while it is offered", () => {
    expect(pickedAgentOf(undefined, LAUNCHER_KINDS)).toBe("devAgent");
    expect(pickedAgentOf("qaTester", LAUNCHER_KINDS)).toBe("qaTester");
    expect(pickedAgentOf("bugMonitor", LAUNCHER_KINDS)).toBe("devAgent");
    expect(pickedAgentOf(42, LAUNCHER_KINDS)).toBe("devAgent");
  });

  it("greys an agent off, closed or never started, not one whose session is open, never « Recherche » nor « Recette »", () => {
    const open = { id: "dev-1", isArchived: false, isClosed: false, isStopped: false, state: "working", pendingProposals: 0 } as unknown as Session;
    expect(isAgentGreyed(undefined, [])).toBe(true);
    expect(isAgentGreyed(agent({ sessionId: null }), [])).toBe(true);
    expect(isAgentGreyed(agent({ kind: "researcher", isEnabled: false }), [])).toBe(false);
    expect(isAgentGreyed(agent({ kind: "devAgent", isEnabled: false, sessionId: "dev-1" }), [])).toBe(true);
    expect(isAgentGreyed(agent(), [])).toBe(true);
    expect(isAgentGreyed(agent(), [open])).toBe(false);
  });
});

describe("dev's « Voie » and « Lancer… » (workbench FR-37)", () => {
  it("follows the window's card chosen last, « Rapide » for a card that is no « Voie »", () => {
    expect(voieOf("deliberate")).toBe("deliberate");
    expect(voieOf("orchestrate")).toBe("orchestrate");
    expect(voieOf("question")).toBe("quick");
    expect(voieOf("grill")).toBe("quick");
  });

  it("opens the window in « Simple » on dev, the card, the text, its questions and the grill", () => {
    expect(devPresetOf({ voie: "mockup", text: "Trier", questions: "business", grill: true })).toEqual({
      mode: "simple",
      agent: "devAgent",
      card: "mockup",
      request: "Trier",
      questions: "business",
      grill: true,
    });
  });

  it("leaves an untouched « Questions » to the window's preset", () => {
    expect(devPresetOf({ voie: "quick", text: "a", questions: null, grill: false })).not.toHaveProperty("questions");
  });

  it("leaves the grill out under « Plusieurs sujets »", () => {
    expect(devPresetOf({ voie: "orchestrate", text: "a", questions: "all", grill: true })).toMatchObject({ card: "orchestrate", grill: false });
  });

  it("carries the menu's single commit and no browser, never its model (FR-53)", () => {
    expect(devPresetOf({ voie: "quick", text: "a", questions: null, grill: false, launch: { noBrowser: true, model: "haiku" } })).toMatchObject({ launchDetails: { singleCommit: false, noBrowser: true } });
    expect(devPresetOf({ voie: "quick", text: "a", questions: null, grill: false, launch: { model: "haiku" } })).not.toHaveProperty("launchDetails");
  });
});

describe("researcher and qa-tester (workbench FR-38, FR-39, FR-41)", () => {
  it("opens the window on the researcher, the text as its question", () => {
    expect(researchPresetOf("Pourquoi ?")).toEqual({ agent: "researcher", request: "Pourquoi ?" });
  });
});
