import { describe, expect, it } from "vitest";
import { DEV_AGENT_REMINDER } from "../../src/features/launches/launches.prompt.js";
import { EVENTS_PROMPT_MAX, EVENTS_TITLE, eventsPromptOf, relayedOf, type OrchestratorEvent } from "../../src/features/sessions/sessions.orchestrators.js";

// `session` BR-42: the prompt of an orchestrator's events, its texts cut and its whole within the launch command's bound.

const CHILD_ID = "5e1b9d70-2c4a-4f83-8d6e-a9f0c3b7e214";
const event = (overrides: Partial<OrchestratorEvent> = {}): OrchestratorEvent => ({
  sessionId: CHILD_ID,
  state: "awaiting-answer",
  request: "Ajoute un tag",
  question: "Quel nom pour le tag ?",
  recap: null,
  ...overrides,
});
const huge = (char: string) => char.repeat(50_000);

describe("eventsPromptOf", () => {
  it("opens with its French title, then each event with its child, state, request, question and recap, oldest first", () => {
    // Act
    const { prompt, sent } = eventsPromptOf([event(), event({ state: "job-done", question: null, recap: "Tag ajouté" })]);

    // Assert
    expect(sent).toBe(2);
    expect(prompt.startsWith(`${EVENTS_TITLE}\n`)).toBe(true);
    expect(prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer\n   Request: Ajoute un tag\n   Question: Quel nom pour le tag ?\n   Recap: (none)`);
    expect(prompt).toContain(`2. Child ${CHILD_ID} · state job-done\n   Request: Ajoute un tag\n   Question: (none)\n   Recap: Tag ajouté`);
  });

  it("gives a work handed to the dev agent as a new subject, a bug's with its id for the child's body", () => {
    // Act
    const { prompt } = eventsPromptOf([{ work: { request: "Ajoute un filtre", bugId: null } }, { work: { request: "Corrige le bouton", bugId: "20261117-101500-1" } }]);

    // Assert
    expect(prompt).toContain("1. Work the person handed you through Selo Ops\n   Work: Ajoute un filtre\n   Start it as a new subject, as your first rule says; then tell the person.");
    expect(prompt).toContain('2. Work the person handed you through Selo Ops · bug 20261117-101500-1\n   Work: Corrige le bouton\n   Start it as a new subject, as your first rule says, "bugId":"20261117-101500-1" added to its body');
    expect(relayedOf([event(), { work: { request: "x", bugId: null } }])).toEqual([CHILD_ID]);
  });

  it("cuts each text, so that the worst event still fits alone", () => {
    // Act
    const { prompt, sent } = eventsPromptOf([event({ request: huge("r"), question: huge("q"), recap: huge("c") })]);

    // Assert
    expect(sent).toBe(1);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(prompt).toMatch(/Request: r+…\n/);
    expect(prompt).toMatch(/Question: q+…\n/);
    expect(prompt).toMatch(/Recap: c+…$/);
  });

  it("sends the oldest events that fit within 20 000 characters, the rest left for the next prompt", () => {
    // Arrange
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), question: huge("q"), recap: huge("c") }));

    // Act
    const { prompt, sent } = eventsPromptOf(events);

    // Assert
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(30);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(eventsPromptOf(events.slice(0, sent + 1)).sent).toBe(sent);
  });

  it("ends a dev agent's prompt with its restatement, counted within 20 000 characters", () => {
    // Arrange (`dev-agent` BR-04)
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), question: huge("q"), recap: huge("c") }));

    // Act
    const { prompt, sent } = eventsPromptOf(events, DEV_AGENT_REMINDER);

    // Assert
    expect(prompt.endsWith(DEV_AGENT_REMINDER)).toBe(true);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThanOrEqual(eventsPromptOf(events).sent);
    expect(eventsPromptOf(events.slice(0, sent + 1), DEV_AGENT_REMINDER).sent).toBe(sent);
  });
});

// `session` BR-48: the children an events prompt gives as waiting on the person.
describe("relayedOf", () => {
  it("gives the children waiting on the person, never those whose state waits on no one", () => {
    // Act
    const relayed = relayedOf([event(), event({ sessionId: "other", state: "awaiting-permission" }), event({ sessionId: "done", state: "job-done" })]);

    // Assert
    expect(relayed).toEqual([CHILD_ID, "other"]);
  });

  it("gives none when the prompt also has a landing to ask the person about", () => {
    // Act
    const relayed = relayedOf([event(), { land: { worktree: "tag", sha: "abc1234", branch: "tag", subject: "feat(tag): add", how: "ask" } }]);

    // Assert
    expect(relayed).toEqual([]);
  });
});
