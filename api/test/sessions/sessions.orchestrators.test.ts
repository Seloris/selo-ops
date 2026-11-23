import { describe, expect, it } from "vitest";
import { DEV_AGENT_REMINDER } from "../../src/features/launches/launches.prompt.js";
import { EVENT_DEBOUNCE, EVENTS_PROMPT_MAX, EVENTS_TITLE, eventSender, eventsPromptOf, isEvent, relayedOf, type OrchestratorEvent } from "../../src/features/sessions/sessions.orchestrators.js";
import type { Session } from "../../src/features/sessions/sessions.schema.js";
import { createTestClock } from "../setup.js";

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

  // `session` BR-39: a question already asked, copied before the done footer, read the relay as « Attend ta réponse » (bug 20261121-084500-1).
  it("asks a question only through the question tool, never repeats one still unanswered, and never ends a questioning turn with the done footer", () => {
    // Act
    const { prompt } = eventsPromptOf([event()]);

    // Assert
    expect(prompt).toContain("A question you must ask the person goes through your question tool, never in this reply's text");
    expect(prompt).toContain("a question you asked earlier that the person has not answered yet stays where you asked it: never repeat it in this reply");
    expect(prompt).toContain("a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, whatever the project's instructions say about it");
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

  it("sends a 50-entry train in one dev agent's prompt, each entry listed once, its subjects cut to fit", () => {
    // Arrange (`session` BR-56's cap)
    const entries = Array.from({ length: 50 }, (_, i) => ({ worktree: `feature-number-${String(i).padStart(2, "0")}`, sha: "a1b2c3d", branch: `worktree-feature-number-${String(i).padStart(2, "0")}`, subject: `feat(home): ${"s".repeat(400)}` }));
    const train: OrchestratorEvent = { train: { entries, how: "ask" } };

    // Act
    const { prompt, sent } = eventsPromptOf([train], DEV_AGENT_REMINDER);

    // Assert
    expect(sent).toBe(1);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(prompt.match(/- worktree feature-number-07,/g)).toHaveLength(1);
    expect(prompt).toContain(`"landing":${JSON.stringify(entries.map((e) => e.worktree))}`);
    expect(prompt).toContain("feature-number-49, in this order");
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

// `session` BR-41: only the states that ask the orchestrator for an action are events.
describe("isEvent", () => {
  it.each<Session["state"]>(["awaiting-answer", "awaiting-permission", "awaiting-commit", "job-done", "turn-ended"])("is an event in %s", (state) => {
    expect(isEvent({ state, isStopped: false, error: null })).toBe(true);
  });

  it.each<Session["state"]>(["working", "starting", "start-blocked", "stopped"])("is no event in %s with no error", (state) => {
    expect(isEvent({ state, isStopped: false, error: null })).toBe(false);
  });

  it("is an event in « Arrêtée » on an error, but never once Selo Ops stopped it", () => {
    expect(isEvent({ state: "stopped", isStopped: false, error: "API Error: overloaded" })).toBe(true);
    expect(isEvent({ state: "stopped", isStopped: true, error: "API Error: overloaded" })).toBe(false);
  });
});

// `session` BR-42: a recipient's events go once none was queued for 30 s, at most 2 min after the first.
describe("eventSender's debounce", () => {
  const START = Date.parse("2026-11-19T10:00:00.000Z");
  const RECIPIENT = { id: "orchestrator", runId: "run-1", canReply: true };
  const setUp = () => {
    const clock = createTestClock();
    const at = (seconds: number) => clock.set(new Date(START + seconds * 1_000).toISOString());
    at(0);
    const replies: string[] = [];
    const sender = eventSender({
      sessions: {
        reply: (id: string) => {
          replies.push(id);
          return Promise.resolve() as never;
        },
      },
      stops: { list: () => Promise.resolve([]) },
      clock,
      inFlight: new Set(),
      label: "test",
    });
    const isDue = async (queued: unknown[], canReply = true) => (await sender.readiness())({ ...RECIPIENT, canReply }, queued);
    return { sender, at, isDue, replies };
  };

  it("holds a first event, then sends it once 30 s passed with no new one", async () => {
    // Arrange
    const { at, isDue } = setUp();

    // Act
    const first = await isDue(["a"]);
    at(29);
    const before = await isDue(["a"]);
    at(30);
    const after = await isDue(["a"]);

    // Assert
    expect([first, before, after]).toEqual([false, false, true]);
  });

  it("restarts the 30 s at each new event, a burst sent as one prompt", async () => {
    // Arrange
    const { at, isDue } = setUp();

    // Act
    await isDue(["a"]);
    at(20);
    const second = await isDue(["a", "b"]);
    at(40);
    const quietSinceFirst = await isDue(["a", "b"]);
    at(50);
    const quietSinceSecond = await isDue(["a", "b"]);

    // Assert
    expect([second, quietSinceFirst, quietSinceSecond]).toEqual([false, false, true]);
  });

  it("sends at most 2 min after the first event, however often new ones come", async () => {
    // Arrange
    const { at, isDue } = setUp();
    const queued: string[] = [];
    const answers: boolean[] = [];

    // Act
    for (let seconds = 0; seconds <= 120; seconds += 20) {
      at(seconds);
      queued.push(String(seconds));
      answers.push(await isDue([...queued]));
    }

    // Assert
    expect(answers).toEqual([false, false, false, false, false, false, true]);
  });

  it("keeps the events of a recipient at work, then sends them as soon as its turn ends once the wait passed", async () => {
    // Arrange
    const { at, isDue } = setUp();
    await isDue(["a"], false);

    // Act
    at(60);
    const whileWorking = await isDue(["a"], false);
    const onTurnEnd = await isDue(["a"]);

    // Assert
    expect([whileWorking, onTurnEnd]).toEqual([false, true]);
  });

  it("starts a new wait for the events queued after a send", async () => {
    // Arrange
    const { sender, at, isDue, replies } = setUp();
    await isDue(["a"]);
    at(30);
    await sender.send(RECIPIENT, "prompt", () => Promise.resolve());

    // Act
    const right = await isDue(["b"]);
    at(60);
    const later = await isDue(["b"]);

    // Assert
    expect(replies).toEqual(["orchestrator"]);
    expect([right, later]).toEqual([false, true]);
  });

  it("gives a new event after a long send its own 30 s, the batch on its way never timing it", async () => {
    // Arrange
    const { sender, at, isDue } = setUp();
    await isDue(["a"]);
    at(30);
    let returned: () => void = () => undefined;
    const removed = new Promise<void>((resolve) => (returned = resolve));
    const sending = sender.send(RECIPIENT, "prompt", () => removed);

    // Act
    const whileSending = await isDue(["a"]);
    returned();
    await sending;
    at(300);
    const right = await isDue(["b"]);
    at(330);
    const later = await isDue(["b"]);

    // Assert
    expect([whileSending, right, later]).toEqual([false, false, true]);
  });

  it("waits 30 s quiet and 2 min at most by default", () => {
    expect(EVENT_DEBOUNCE).toEqual({ quietMs: 30_000, maxWaitMs: 120_000 });
  });
});
