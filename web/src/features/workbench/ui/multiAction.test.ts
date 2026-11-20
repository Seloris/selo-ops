import { describe, expect, it } from "vitest";
import { actionOf, bugRequestOf, chosenAfter, cutTitle, freeRequestOf, maxOf, MULTI_MAX, multiActionStates, multiErrorText, openingAction, todoOfText } from "./multiAction.ts";

const idle = { canReply: true, state: "turn-ended", origin: "cli" } as const;
const base = { where: "detail" as const, target: idle, hasDevAgent: true, isCliOff: false, isAgentOff: false };

describe("cutTitle (project BR-09, todo BR-05)", () => {
  it("keeps a text of 80 characters or less", () => {
    expect(cutTitle("Short idea")).toBe("Short idea");
    expect(cutTitle("a".repeat(80))).toBe("a".repeat(80));
  });

  it("cuts a longer text at a word before 80 characters, with « … »", () => {
    const text = `${"word ".repeat(20)}end`;
    const title = cutTitle(text);
    expect(title.endsWith("…")).toBe(true);
    expect(title.length).toBeLessThanOrEqual(80);
    expect(title.slice(0, -1).endsWith("word")).toBe(true);
  });

  it("cuts a text with no space past the middle at 79 characters", () => {
    expect(cutTitle("x".repeat(100))).toBe(`${"x".repeat(79)}…`);
  });
});

describe("todoOfText, bugRequestOf and freeRequestOf (project BR-09)", () => {
  it("takes a short text as its title alone", () => {
    expect(todoOfText("Fix the header")).toEqual({ title: "Fix the header" });
  });

  it("keeps the whole text as description when the title is cut", () => {
    const text = "y ".repeat(60).trim();
    expect(todoOfText(text)).toEqual({ title: cutTitle(text), description: text });
  });

  it("asks the dev agent to fix the bug described", () => {
    expect(bugRequestOf("the toast stays")).toBe("Fix this bug: the toast stays");
  });

  it("asks the agent to answer itself, starting no work", () => {
    const prompt = freeRequestOf("what is left on the header?");
    expect(prompt.endsWith("what is left on the header?")).toBe(true);
    expect(prompt).toContain("start no child session");
  });

  it("keeps a « Libre » reply at its limit within the 2000 characters of a reply", () => {
    expect(maxOf("dev")).toBe(MULTI_MAX);
    expect(freeRequestOf("x".repeat(maxOf("free"))).length).toBe(MULTI_MAX);
  });
});

describe("multiActionStates (project BR-09, sessions-live FR-115, workbench FR-24)", () => {
  it("opens every action on a session that takes a reply", () => {
    const states = multiActionStates(base);
    for (const action of ["dev", "free", "idea", "bug", "todo", "qa"] as const) expect(states[action]).toEqual({ isOff: false, reason: null });
    expect(openingAction(states)).toBe("dev");
  });

  it("blocks « Envoyer » of « Dev maintenant » with FR-66's reasons, the other actions open", () => {
    const working = multiActionStates({ ...base, target: { canReply: false, state: "working", origin: "cli" } });
    expect(working.dev).toEqual({ isOff: false, reason: "La session travaille encore" });
    expect(working.free).toEqual(working.dev);
    expect(working.idea.reason).toBeNull();
    expect(multiActionStates({ ...base, target: { canReply: false, state: "awaiting-answer", origin: "cli" } }).dev.reason).toContain("attend ta réponse");
    expect(multiActionStates({ ...base, target: { canReply: false, state: "turn-ended", origin: "app" } }).dev.reason).toContain("app Claude");
  });

  it("blocks it while the CLI mode is off, then while the dev agent is switched off", () => {
    expect(multiActionStates({ ...base, isCliOff: true, isAgentOff: true }).dev.reason).toBe("Mode CLI désactivé dans Réglages");
    expect(multiActionStates({ ...base, isAgentOff: true }).dev.reason).toBe("Agent dev désactivé : active-le depuis sa ligne");
    expect(multiActionStates({ ...base, isAgentOff: true }).bug.reason).toBeNull();
  });

  it("refuses « Recette » while the CLI mode is off, its reason above « Envoyer », whatever the dev agent (project BR-09)", () => {
    expect(multiActionStates({ ...base, isCliOff: true }).qa).toEqual({ isOff: false, reason: "Mode CLI désactivé dans Réglages" });
    expect(multiActionStates({ ...base, where: "workbench", target: null, hasDevAgent: false }).qa).toEqual({ isOff: false, reason: null });
  });

  it("greys « Bug » in an orchestrator whose project has no dev agent", () => {
    const states = multiActionStates({ ...base, hasDevAgent: false });
    expect(states.bug).toEqual({ isOff: true, reason: "Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier un bug" });
    expect(states.dev.isOff).toBe(false);
    expect(openingAction(states)).toBe("dev");
  });

  it("greys « Dev maintenant » and « Bug » in the Dashboard Projet with no dev agent, which opens on « Idée »", () => {
    const states = multiActionStates({ ...base, where: "workbench", target: null, hasDevAgent: false });
    const reason = "Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui parler ou lui confier un bug";
    expect(states.dev).toEqual({ isOff: true, reason });
    expect(states.free).toEqual({ isOff: true, reason });
    expect(states.bug).toEqual({ isOff: true, reason });
    expect(states.todo.isOff).toBe(false);
    expect(openingAction(states)).toBe("idea");
  });

  it("greys « Dev maintenant » alone, with its own reason, while the dev agent's session is not listed", () => {
    const states = multiActionStates({ ...base, where: "workbench", target: null, hasDevAgent: true });
    expect(states.dev).toEqual({ isOff: true, reason: "Session de l'agent dev introuvable : rouvre-la depuis « Agent dev » dans Sessions live pour lui parler" });
    expect(states.free).toEqual(states.dev);
    expect(states.bug).toEqual({ isOff: false, reason: null });
    expect(openingAction(states)).toBe("idea");
  });
});

describe("actionOf and chosenAfter (project BR-09, workbench FR-24)", () => {
  const withAgent = multiActionStates(base);
  const withoutAgent = multiActionStates({ ...base, where: "workbench", target: null, hasDevAgent: false });

  it("shows the opening action until the person picks one, then their pick", () => {
    expect(actionOf(null, withAgent)).toBe("dev");
    expect(actionOf(null, withoutAgent)).toBe("idea");
    expect(actionOf("todo", withAgent)).toBe("todo");
  });

  it("falls back to the opening action when the pick is greyed meanwhile", () => {
    expect(actionOf("bug", withoutAgent)).toBe("idea");
    expect(actionOf("dev", withoutAgent)).toBe("idea");
    expect(actionOf("free", withoutAgent)).toBe("idea");
  });

  it("goes back to the opening choice after a non-reply success, keeps « Dev maintenant » or « Libre » after a reply", () => {
    for (const action of ["idea", "bug", "todo"] as const) expect(chosenAfter(action)).toBeNull();
    expect(chosenAfter("dev")).toBe("dev");
    expect(chosenAfter("free")).toBe("free");
  });
});

describe("multiErrorText (project BR-09, workbench FR-10)", () => {
  it("words a reply's refusal as « Répondre » does", () => {
    expect(multiErrorText("dev", "reply_in_progress", "")).toContain("déjà partie");
    expect(multiErrorText("free", "reply_in_progress", "")).toContain("déjà partie");
  });

  it("words an idea, bug or to-do refusal by its code", () => {
    expect(multiErrorText("idea", "idea_write_failed", "x")).toBe("le fichier des idées n'a pas pu être écrit");
    expect(multiErrorText("idea", "ideas_unreadable", "x")).toBe("le fichier des idées est illisible");
    expect(multiErrorText("bug", "no_dev_agent", "x")).toBe("aucun agent dev pour ce projet");
    expect(multiErrorText("todo", null, "boom")).toBe("erreur inconnue");
  });
});
