import { describe, expect, it } from "vitest";
import { DEV_AGENT_EVENTS_REMINDER } from "../../src/features/launches/launches.prompt.js";
import { apiUrlLineOf, apiUrlPromptOf, EVENT_DEBOUNCE, EVENTS_PROMPT_MAX, EVENTS_TITLE, eventSender, eventsPromptOf, isEvent, isWakeEvent, relayedOf, rotationTokensOf, waitingDescendantsOf, wakingOf, withoutPastWaits, type OrchestratorEvent } from "../../src/features/sessions/sessions.orchestrators.js";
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
const API = "http://127.0.0.1:3900";
const huge = (char: string) => char.repeat(50_000);

// `dev-agent` BR-15: the context past which a dev agent is replaced.
describe("rotationTokensOf", () => {
  it.each([
    ["no compaction window set, whatever the model", null, 300_000],
    ["a window far above", 1_000_000, 300_000],
    ["a window of 400k", 400_000, 300_000],
    ["a window of 300k, never reached whole", 300_000, 225_000],
    ["a window of 200k", 200_000, 150_000],
    ["a window too small to leave a fresh dev agent room, left to Claude Code's compaction", 100_000, 150_000],
  ])("gives the threshold for %s", (_, window, tokens) => {
    expect(rotationTokensOf(window)).toBe(tokens);
  });
});

describe("eventsPromptOf", () => {
  it("opens with its French title, then each event with its child, state, request, question and recap, oldest first", () => {
    // Act
    const { prompt, sent } = eventsPromptOf([event(), event({ state: "job-done", question: null, recap: "Tag ajouté" })], API);

    // Assert
    expect(sent).toBe(2);
    expect(prompt.startsWith(`${EVENTS_TITLE}\n`)).toBe(true);
    expect(prompt).toContain(`1. Child ${CHILD_ID} · state awaiting-answer\n   Request: Ajoute un tag\n   Question: Quel nom pour le tag ?\n   Recap: (none)`);
    expect(prompt).toContain(`2. Child ${CHILD_ID} · state job-done\n   Request: Ajoute un tag\n   Question: (none)\n   Recap: Tag ajouté`);
    // `session` BR-76: the states named as Selo Ops' tool gives them.
    expect(prompt).toContain("(`state` as list_children gives it)");
    expect(prompt).not.toContain("GET /v1/sessions");
  });

  it("states Selo Ops' current API address, in place of any other its launch prompt or earlier turns gave (`session` BR-60)", () => {
    // Act
    const { prompt } = eventsPromptOf([event()], API);

    // Assert
    expect(prompt).toContain(`Selo Ops' API is now at ${API}: use this address for every call to Selo Ops' API, in place of any other address your launch prompt or your earlier turns gave for it.`);
  });

  // `session` BR-39: a question already asked, copied before the done footer, read the relay as « Attend ta réponse » (bug 20261121-084500-1).
  it("asks a question only through the question tool, never repeats one still unanswered, and never ends a questioning turn with the done footer", () => {
    // Act
    const { prompt } = eventsPromptOf([event()], API);

    // Assert
    expect(prompt).toContain("A question you must ask the person goes through your question tool, never in this reply's text");
    expect(prompt).toContain("a question you asked earlier that the person has not answered yet stays where you asked it: never repeat it in this reply");
    expect(prompt).toContain("a turn that asks the person a question never ends with the « ✅ JOB DONE » footer, whatever the project's instructions say about it");
  });

  // Ticket #147: an agent kept the URL of its launch's API, stopped since, and called it on a « work » event.
  it("gives the current API address to children's states and works alike, dev agent or not", () => {
    // Act
    const prompts = [eventsPromptOf([event()], API).prompt, eventsPromptOf([{ work: { request: "Ajoute un filtre", bugId: null } }], API, DEV_AGENT_EVENTS_REMINDER).prompt];

    // Assert
    for (const prompt of prompts) {
      expect(prompt.startsWith(`${EVENTS_TITLE}
`)).toBe(true);
      expect(prompt).toContain(apiUrlLineOf(API));
    }
  });

  // Ticket #189: a long orchestrator answered in English once its launch prompt's language rule was compacted away.
  it("ends every prompt an orchestrator or a dev agent gets after its launch with the language line (`session` BR-69)", () => {
    // Act
    const prompts = [
      eventsPromptOf([event()], API).prompt,
      eventsPromptOf([{ work: { request: "Ajoute un filtre", bugId: null } }], API, DEV_AGENT_EVENTS_REMINDER).prompt,
      apiUrlPromptOf(API),
    ];

    // Assert
    for (const prompt of prompts) expect(prompt.endsWith("\n\nAnswer the person in French.")).toBe(true);
  });

  it("gives a work handed to the dev agent as a new subject, a bug's with its id for the child's body", () => {
    // Act
    const { prompt } = eventsPromptOf([{ work: { request: "Ajoute un filtre", bugId: null } }, { work: { request: "Corrige le bouton", bugId: "20261117-101500-1" } }], API);

    // Assert
    expect(prompt).toContain("1. Work the person handed you through Selo Ops\n   Work: Ajoute un filtre\n   Start it as a new subject, as your first rule says; then tell the person.");
    expect(prompt).toContain('2. Work the person handed you through Selo Ops · bug 20261117-101500-1\n   Work: Corrige le bouton\n   Start it as a new subject, as your first rule says, "bugId":"20261117-101500-1" added to launch_child\'s arguments');
    // `bug-monitor` BR-17: `bug_not_open` is also given for a bug fixed or dismissed.
    expect(prompt).toContain("a launch refused with bug_not_open: the bug is no longer open (its fix already launched, or the bug fixed or dismissed), start none; then tell the person.");
    expect(relayedOf([event(), { work: { request: "x", bugId: null } }])).toEqual([CHILD_ID]);
  });

  // `dev-agent` BR-10, `sessions-live` FR-183: an « Action suivante » handed goes on in its session's folder.
  it("gives a work handed with its folder as a child in that folder, its command as it is, no new worktree", () => {
    // Act
    const { prompt } = eventsPromptOf([{ work: { request: "/selo-flow:pilot fix x --worktree w", bugId: null, folder: "C:/repo/.claude/worktrees/w" } }], API);

    // Assert
    expect(prompt).toContain(
      "   Work: /selo-flow:pilot fix x --worktree w\n   Start it as a child in folder C:/repo/.claude/worktrees/w (its projectId from list_projects), its command the work as it is, no option added and no new worktree, in place of your first rule's launch: it is the next step of a session's work there; then tell the person.",
    );
  });

  it("gives a work handed on from another project with that project, its ticket keys for the child's body (`dev-agent` BR-14)", () => {
    // Act
    const { prompt } = eventsPromptOf([{ work: { request: "#3 Hook: corrige", bugId: null, ticketId: 3, originProjectId: "C--WS-selo-ops" } }], API);

    // Assert
    expect(prompt).toContain("1. Work handed on to you from project C--WS-selo-ops\n");
    expect(prompt).toContain('"ticketId":3,"ticketProjectId":"C--WS-selo-ops" added to launch_child\'s arguments, so that Selo Ops moves ticket #3 of project C--WS-selo-ops along with its session');
  });

  it("asks a ticket's work to carry its files in its child's launch (`ticket` BR-14)", () => {
    // Act
    const { prompt } = eventsPromptOf([{ work: { request: "#1 Export: En Markdown\n\n[attached: C:\\a\\x\\trace.log]", bugId: null, ticketId: 1, attachments: ["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] } }], API);

    // Assert
    expect(prompt).toContain('"attachments":["0f3c7b1e-6d2a-4c58-9a1b-2e4f6d8c0a13"] added to launch_child\'s arguments and each [attached: …] reference of the work kept whole right after the request in its command, before any flag');
  });

  it("gives a work's launch choices as the options, the model and the effort of its child, in pilot's order (`dev-agent` BR-12)", () => {
    // Act
    const { prompt } = eventsPromptOf([
      { work: { request: "Exporte", bugId: null, launch: { lane: "blueprint", mockup: true, singleCommit: true, noBrowser: true, model: "sonnet", effort: "high" } } },
      { work: { request: "Corrige", bugId: null, launch: { model: null } } },
      { work: { request: "Range", bugId: null, launch: { effort: "max" } } },
    ], API);

    // Assert
    expect(prompt).toContain("   Launch choices the person made, in place of your own: the options --mockup --blueprint --single-commit --no-browser, in that order before --worktree; \"model\":\"sonnet\" added to launch_child's arguments; \"effort\":\"high\" added to launch_child's arguments. Choose the rest as your first rule says.");
    expect(prompt).toContain('   Launch choices the person made, in place of your own: "model":null added to launch_child\'s arguments. Choose the rest as your first rule says.');
    expect(prompt).toContain('   Launch choices the person made, in place of your own: "effort":"max" added to launch_child\'s arguments. Choose the rest as your first rule says.');
  });

  it("tells the dev agent to drop --worktree and start in the project's checkout when the person chose it (`dev-agent` BR-12)", () => {
    // Act
    const { prompt } = eventsPromptOf([
      { work: { request: "Exporte", bugId: null, launch: { lane: "fastlane", checkout: true } } },
      { work: { request: "Corrige", bugId: null, launch: { checkout: true } } },
    ], API);

    // Assert
    expect(prompt).toContain("   Launch choices the person made, in place of your own: the options --fastlane, in that order; no --worktree: its command drops --worktree and it starts in the project's checkout (its `root` as {folder}), so that it works directly on the base branch, with no landing entry to wait for. Choose the rest as your first rule says.");
    expect(prompt).toContain("   Launch choices the person made, in place of your own: no --worktree: its command drops --worktree");
    expect(prompt).not.toContain("before --worktree");
  });

  it("asks the business questions first in place of `--questions none`, the request left as the person wrote it (`dev-agent` BR-12)", () => {
    // Act
    const { prompt } = eventsPromptOf([
      { work: { request: "Exporte", bugId: null, launch: { mockup: true, grill: true } } },
      { work: { request: "Corrige", bugId: null, launch: { checkout: true, grill: true } } },
    ], API);

    // Assert
    expect(prompt).toContain("the options --mockup, in that order before --worktree; --questions business in place of --questions none, last in its command, never both: {work} is then the request as the person wrote it");
    expect(prompt).toContain("with no landing entry to wait for; --questions business in place of --questions none");
    expect(prompt).toContain("you answer none of them in the person's place. Choose the rest as your first rule says.");
  });

  it("cuts each text, so that the worst event still fits alone", () => {
    // Act
    const { prompt, sent } = eventsPromptOf([event({ request: huge("r"), question: huge("q"), recap: huge("c") })], API);

    // Assert
    expect(sent).toBe(1);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(prompt).toMatch(/Request: r+…\n/);
    expect(prompt).toMatch(/Question: q+…\n/);
    expect(prompt).toMatch(/Recap: c+…\n\nAnswer the person in French\.$/);
  });

  it("sends the oldest events that fit within 20 000 characters, the rest left for the next prompt", () => {
    // Arrange
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), question: huge("q"), recap: huge("c") }));

    // Act
    const { prompt, sent } = eventsPromptOf(events, API);

    // Assert
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(30);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(eventsPromptOf(events.slice(0, sent + 1), API).sent).toBe(sent);
  });

  it("ends a dev agent's prompt with its restatement, counted within 20 000 characters", () => {
    // Arrange (`dev-agent` BR-04)
    const events = Array.from({ length: 30 }, () => event({ request: huge("r"), question: huge("q"), recap: huge("c") }));

    // Act
    const { prompt, sent } = eventsPromptOf(events, API, DEV_AGENT_EVENTS_REMINDER);

    // Assert
    expect(prompt.endsWith(DEV_AGENT_EVENTS_REMINDER)).toBe(true);
    expect(prompt.length).toBeLessThanOrEqual(EVENTS_PROMPT_MAX);
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThanOrEqual(eventsPromptOf(events, API).sent);
    expect(eventsPromptOf(events.slice(0, sent + 1), API, DEV_AGENT_EVENTS_REMINDER).sent).toBe(sent);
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
});

// `session` BR-48: the descendants, at any depth, waiting on the person.
describe("waitingDescendantsOf", () => {
  const row = (id: string, state: Session["state"], extra: Partial<Pick<Session, "isClosed" | "isArchived" | "pendingWork">> = {}) => ({ id, state, isClosed: false, isArchived: false, pendingWork: null as Session["pendingWork"], ...extra });
  const parents: Record<string, string> = { child: "orch", grandchild: "child", closed: "child", ended: "child", sibling: "orch", other: "elsewhere", a: "b", b: "a" };

  it("gives the open descendants waiting on the person at any depth, never another tree, and ends on a loop of links", () => {
    // Arrange
    const sessions = [
      row("orch", "awaiting-answer"),
      row("child", "turn-ended"),
      row("grandchild", "awaiting-answer"),
      row("closed", "awaiting-commit", { isClosed: true }),
      row("ended", "awaiting-commit", { pendingWork: "ended" }),
      row("sibling", "awaiting-permission"),
      row("other", "awaiting-answer"),
      row("a", "awaiting-answer"),
      row("b", "awaiting-answer"),
    ];

    // Act
    const waiting = waitingDescendantsOf("orch", sessions, (id) => parents[id] ?? null);

    // Assert
    expect(waiting).toEqual(["grandchild", "sibling"]);
    expect(waitingDescendantsOf("a", sessions, (id) => parents[id] ?? null)).toEqual(["b"]);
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

// `session` BR-41: an event that asks nothing of the orchestrator never wakes it.
describe("isWakeEvent", () => {
  const child = { state: "job-done" as Session["state"], isStopped: false, error: null, question: null, recap: "Tag ajouté", nextAction: null };

  it("drops a « Job done » with no question, no next step and no chained work", () => {
    expect(isWakeEvent(child, false)).toBe(false);
  });

  it("wakes on a « Job done » with a question, a next step or a chained work", () => {
    expect(isWakeEvent({ ...child, question: "On garde le tag ?" }, false)).toBe(true);
    expect(isWakeEvent({ ...child, nextAction: "/selo-flow:pilot fix" }, false)).toBe(true);
    expect(isWakeEvent(child, true)).toBe(true);
  });

  it("drops a turn ended with no question nor recap, and wakes on one with either", () => {
    expect(isWakeEvent({ ...child, state: "turn-ended", recap: null }, false)).toBe(false);
    expect(isWakeEvent({ ...child, state: "turn-ended" }, false)).toBe(true);
    expect(isWakeEvent({ ...child, state: "turn-ended", recap: null, question: "Quel nom ?" }, false)).toBe(true);
  });

  it("still wakes on a failure and on a question, and never on a state that is no event", () => {
    expect(isWakeEvent({ ...child, state: "stopped", error: "API Error: overloaded", recap: null }, false)).toBe(true);
    expect(isWakeEvent({ ...child, state: "awaiting-permission", recap: null }, false)).toBe(true);
    expect(isWakeEvent({ ...child, state: "working" }, true)).toBe(false);
  });
});

// `session` BR-41, `dev-agent` BR-15: what an event carries so that the orchestrator reads no conversation.
describe("eventsPromptOf's extras", () => {
  it("gives a child's landing in « File de merge » with the queue's count, a failed landing, and its chained works", () => {
    // Act
    const { prompt } = eventsPromptOf(
      [event({ state: "job-done", question: null, landing: "ready", mergeQueue: 3, worktree: "tag-filter", chained: ["Ajoute le filtre"] }), event({ state: "stopped", question: null, landing: "failed" })],
      API,
    );

    // Assert: `dev-agent` BR-17, the worktree its merge tools take.
    expect(prompt).toContain("   Landing: registered in « File de merge » as worktree tag-filter, 3 work(s) waiting there");
    expect(prompt).toContain("   Chained after this child, launch it now as your first rule says: Ajoute le filtre");
    expect(prompt).toContain("   Landing: its landing failed");
  });

  it("says a child's landing waiting in « File de test » is never landed (`project` BR-56)", () => {
    // Act
    const { prompt } = eventsPromptOf([event({ state: "job-done", question: null, landing: "test", worktree: "tag-filter" })], API);

    // Assert
    expect(prompt).toContain("   Landing: registered in « File de test » as worktree tag-filter, it waits for the person's own test: never land it");
    expect(prompt).not.toContain("File de merge");
  });

  it("gives a held launch back with why its start was refused", () => {
    // Act
    const { prompt } = eventsPromptOf([event({ state: "job-done", question: null, chained: ["launch_child {}"], refusal: "launch_failed disk full" })], API);

    // Assert
    expect(prompt).toContain("   Held behind this session, its start refused (launch_failed disk full): correct that, then launch it again: launch_child {}");
    expect(prompt).not.toContain("Chained after this child");
  });

  it("gives a held launch that may have started back to be looked for before any other launch", () => {
    // Act
    const { prompt } = eventsPromptOf([event({ state: "job-done", question: null, chained: ["launch_child {}"], refusal: "launch_timeout", isMaybeStarted: true })], API);

    // Assert
    expect(prompt).toContain("   Held behind this session, its start cut short (launch_timeout), so its session may be running: check the project's sessions for this work first, and launch it again only when none does it: launch_child {}");
    expect(prompt).not.toContain("correct that");
  });
});

// `session` BR-42: a recipient's events go once none was queued for 30 s, at most 2 min after the first.
// `session` BR-41: a child waiting on the person wakes a plain orchestrator, never a dev agent.
describe("wakingOf", () => {
  const wait = event({ state: "awaiting-commit" });
  const permission = event({ state: "awaiting-permission" });
  const end = event({ state: "job-done" });
  const work: OrchestratorEvent = { work: { request: "Ajoute un filtre", bugId: null } };

  it("leaves a child's wait out for a dev agent alone, unless it gives a work back", () => {
    // Arrange
    const givenBack = event({ state: "awaiting-answer", chained: ["launch_child {}"], refusal: "launch_failed" });

    // Assert
    expect(wakingOf([wait, permission, end, work, givenBack], true)).toEqual([end, work, givenBack]);
    expect(wakingOf([wait, end, work], false)).toEqual([wait, end, work]);
  });
});

describe("withoutPastWaits", () => {
  const wait = event({ runId: "run-1" });
  const child = (over: object = {}) => new Map([[CHILD_ID, { state: "awaiting-answer" as const, runId: "run-1", isArchived: false, ...over }]]);

  it("keeps the latest wait of a child still in it, and every other event", () => {
    // Arrange
    const later = event({ runId: "run-1", question: "Quelle couleur ?" });
    const end = event({ state: "job-done", runId: "run-0" });

    // Assert
    expect(withoutPastWaits([wait, end, later], child())).toEqual([end, later]);
    expect(withoutPastWaits([event()], child())).toHaveLength(1);
  });

  it("drops the wait of a child in another state or run, archived or gone", () => {
    for (const byId of [child({ state: "working" }), child({ runId: "run-2" }), child({ isArchived: true }), new Map()]) expect(withoutPastWaits([wait], byId)).toEqual([]);
  });
});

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
    const isDue = async (queued: unknown[], canReply = true, isUrgent = false) => (await sender.readiness())({ ...RECIPIENT, canReply }, queued, isUrgent);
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

  // `dev-agent` BR-10: a work the person handed goes on the first tick.
  it("sends at once a work the person handed, never to a recipient at work", async () => {
    // Arrange
    const { isDue } = setUp();

    // Act
    const atWork = await isDue(["a"], false, true);
    const idle = await isDue(["a"], true, true);

    // Assert
    expect([atWork, idle]).toEqual([false, true]);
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
