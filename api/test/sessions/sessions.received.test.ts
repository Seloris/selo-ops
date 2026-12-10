import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { devAgentResumePromptOf } from "../../src/features/sessions/sessions.agents.js";
import { bugEventsPromptOf } from "../../src/features/sessions/sessions.bugmonitor.js";
import { createConversationReader } from "../../src/features/sessions/sessions.conversation.js";
import { apiUrlPromptOf, EVENTS_TITLE, eventsPromptOf } from "../../src/features/sessions/sessions.orchestrators.js";

// sessions-live FR-162: what the person did not type, on fictional jsonl fixtures in a temporary folder.

const dir = mkdtempSync(join(tmpdir(), "selo-ops-received-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let fileCount = 0;
const transcript = (lines: unknown[]) => {
  fileCount += 1;
  const path = join(dir, `t-${fileCount}.jsonl`);
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return path;
};
const reader = createConversationReader();
const messagesOf = (lines: unknown[]) => reader.read(transcript(lines), {})?.messages ?? [];

const AT = "2026-01-01T09:00:00.000Z";
const user = (content: unknown, extra: Record<string, unknown> = {}) => ({ type: "user", timestamp: AT, message: { role: "user", content }, ...extra });
const claude = (id: string) => ({ type: "assistant", timestamp: AT, message: { id, model: "claude-opus-5-5", role: "assistant", content: [{ type: "text", text: "Noté." }] } });

const HEAD = "[Subagent hand-back] The text below is the final report of a subagent. The report follows:";
const REMINDER = "That \"other Claude session\" is an agent working inside this same session.";
const TASK = "a1b2c3d4e5f6";
const frameOf = (body: string) => `Another Claude session sent a message:\n<agent-message from="${TASK}">\n${body}\n</agent-message>\n\n${REMINDER}`;
const handback = (report: string, { name, note = "", taskId = TASK }: { name?: string; note?: string; taskId?: string } = {}) => {
  const body = `${note}${HEAD}\n${report.replace(/^(?=.)/gm, "  ")}`;
  return user(frameOf(body), { isMeta: true, promptSource: "system", origin: { kind: "peer", handback: true, from: taskId, senderTaskId: taskId, body, ...(name === undefined ? {} : { name }) } });
};
const notification = (status: string, taskId = TASK) => `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<status>${status}</status>\n<summary>Agent done</summary>\n</task-notification>`;
const ownTurn = (status: string, taskId?: string) => user(notification(status, taskId), { promptSource: "system", origin: { kind: "task-notification" } });
const midTurn = (status: string, taskId?: string) => ({ type: "attachment", timestamp: AT, attachment: { type: "queued_command", prompt: notification(status, taskId), origin: { kind: "task-notification" } } });

describe("messages the person did not type", () => {
  describe("a subagent's report", () => {
    it("gives its text without the frame's indentation, and the frame apart, a note above it included", () => {
      // Act
      const [message] = messagesOf([handback("Result: OK\n\n- one\n  - two", { name: "Explore", note: "A note above.\n" })]);

      // Assert
      expect(message?.received).toMatchObject({ kind: "report", sender: "Explore", sessionId: null, isFailed: false, text: "Result: OK\n\n- one\n  - two", typed: [] });
      expect(message?.received?.frame).toBe(`Another Claude session sent a message:\n<agent-message from="${TASK}">\nA note above.\n${HEAD}\n\n</agent-message>\n\n${REMINDER}`);
    });

    it("keeps the message's part as the launches read it (`session` BR-43), and gives no sender when the line names none", () => {
      // Act
      const [message] = messagesOf([handback("Fini.")]);

      // Assert
      expect(message?.parts).toEqual([{ kind: "text", text: `Message de la session «  » :\n${HEAD}\n  Fini.` }]);
      expect(message?.received?.sender).toBeNull();
    });

    it.each([
      ["failed", ownTurn, true],
      ["killed", midTurn, true],
      ["failed", midTurn, true],
      ["completed", ownTurn, false],
      ["stopped", ownTurn, false],
    ])("reads the end of its task, %s", (status, end, isFailed) => {
      // Act
      const messages = messagesOf([handback("Rapport partiel.", { name: "Explore" }), claude("m1"), end(status)]);

      // Assert: the notification is no message
      expect(messages.map((m) => m.received?.isFailed)).toEqual([isFailed, undefined]);
    });

    it("pairs an end with its own task's latest report only", () => {
      // Act
      const messages = messagesOf([
        handback("Un.", { name: "Explore" }),
        midTurn("completed"),
        handback("Deux.", { name: "Explore", taskId: "b2" }),
        handback("Trois.", { name: "Explore" }),
        midTurn("failed"),
        midTurn("completed", "b2"),
      ]);

      // Assert
      expect(messages.map((m) => m.received?.isFailed)).toEqual([false, false, true]);
    });

    it("reads the end written after an older page", () => {
      // Arrange
      const path = transcript([handback("Rapport.", { name: "Explore" }), user("Suite"), midTurn("failed")]);
      const last = reader.read(path, {})?.messages[1]?.offset ?? -1;

      // Act
      const older = reader.read(path, { before: last });

      // Assert
      expect(older?.messages.map((m) => m.received?.isFailed)).toEqual([true]);
    });

    it("leaves the end to a later report of the same task written after an older page", () => {
      // Arrange
      const path = transcript([handback("Un.", { name: "Explore" }), handback("Deux.", { name: "Explore" }), midTurn("failed")]);
      const second = reader.read(path, {})?.messages[1]?.offset ?? -1;

      // Act
      const older = reader.read(path, { before: second });

      // Assert
      expect(older?.messages.map((m) => m.received?.isFailed)).toEqual([false]);
    });

    it.each([
      ["runner", "Result: FAILED, 2 tests", true],
      ["selo-flow:runner", "Result: FAILED", true],
      ["runner", "Result: OK", false],
      ["runner", "Done.\nResult: FAILED", false],
      ["reviewer", "Result: FAILED", false],
    ])("%s reporting « %s » is failed: %s", (name, report, isFailed) => {
      expect(messagesOf([handback(report, { name })])[0]?.received?.isFailed).toBe(isFailed);
    });
  });

  it("gives another session's message with its sender's id, never a `uds:` address", () => {
    // Arrange
    const from = "local_5b7d2c1e-8f3a-4e6b-9c0d-1a2b3c4d5e6f";
    const peer = (sender: string) =>
      user(`Another Claude session sent a message:\n<cross-session-message from="${sender}" from-name="factures">\nLe module est prêt.\n</cross-session-message>\n\n${REMINDER}`, {
        isMeta: true,
        origin: { kind: "peer", from: sender, name: "factures", body: "Le module est prêt." },
      });

    // Act
    const [known, local] = messagesOf([peer(from), peer("uds:\\\\.\\pipe\\x")]);

    // Assert
    expect(known?.received).toMatchObject({ kind: "session", sender: "factures", sessionId: from, text: "Le module est prêt." });
    expect(known?.received?.frame).toContain(`<cross-session-message from="${from}"`);
    expect(local?.received?.sessionId).toBeNull();
  });

  it("gives an agent's message of the same session, no report, as an agent's", () => {
    // Act
    const [message] = messagesOf([user(frameOf("Je commence."), { isMeta: true, origin: { kind: "peer", from: TASK, senderTaskId: TASK, name: "senior-dev", body: "Je commence." } })]);

    // Assert
    expect(message?.received).toMatchObject({ kind: "agent", sender: "senior-dev", sessionId: null, text: "Je commence." });
  });

  it("keeps what the person typed in other blocks of the same message", () => {
    // Act
    const [message] = messagesOf([
      user([{ type: "text", text: frameOf("Je commence.") }, { type: "text", text: "Tiens-en compte." }, { type: "image", source: {} }], { isMeta: true, origin: { kind: "peer", from: TASK, senderTaskId: TASK, name: "senior-dev", body: "Je commence." } }),
    ]);

    // Assert
    expect(message?.received?.typed).toEqual([{ kind: "text", text: "Tiens-en compte." }, { kind: "image" }]);
  });

  it("leaves a frame the person pasted as theirs", () => {
    // Act
    const [message] = messagesOf([user(`Regarde :\n[Subagent hand-back] The text below…\n  Result: FAILED`, { promptSource: "typed", origin: { kind: "human" } })]);

    // Assert
    expect(message?.received).toBeNull();
  });

  describe("a prompt of Selo Ops", () => {
    const typed = { promptSource: "typed", origin: { kind: "human" } };
    const CHILD = "00000000-0000-4000-8000-000000000001";

    it("gives an orchestrator's events, the header, the API line and the last reminder in the frame", () => {
      // Arrange
      const { prompt } = eventsPromptOf([{ sessionId: CHILD, state: "job-done", request: "Ajoute l'export", question: null, recap: "L'export est en place" }], "http://127.0.0.1:3101");

      // Act
      const [message] = messagesOf([user(prompt, typed)]);

      // Assert
      expect(message?.received).toMatchObject({ kind: "selo-ops", sender: null, sessionId: null, isFailed: false });
      expect(message?.received?.text).toBe(`1. Child ${CHILD} · state job-done\n   Request: Ajoute l'export\n   Question: (none)\n   Recap: L'export est en place`);
      expect(message?.received?.frame.startsWith(EVENTS_TITLE)).toBe(true);
      expect(message?.received?.frame.endsWith("Answer the person in French.")).toBe(true);
      expect(message?.parts).toEqual([{ kind: "text", text: prompt }]);
    });

    it("gives the bug monitor's events, its numbered rules in the frame", () => {
      // Arrange
      const { prompt } = bugEventsPromptOf({ bugsDir: "/bugs", apiUrl: "http://127.0.0.1:3101" }, [{ sessionId: CHILD, runId: "r1", project: "atelier-web", folder: "/atelier", request: "Trier", recap: null }], false);

      // Act
      const [message] = messagesOf([user(prompt, typed)]);

      // Assert
      expect(message?.received?.text).toBe(`1. Session ${CHILD} · project atelier-web · folder /atelier\n   Request: Trier\n   Recap: (none)`);
    });

    it("gives a dev agent's work with its launch choices, and every event of the prompt", () => {
      // Arrange
      const child = { sessionId: CHILD, state: "job-done" as const, request: "Trier", question: null, recap: "Trié" };
      const work = { work: { request: "Ajoute l'export", bugId: null, launch: { lane: "fastlane" as const } } };
      const { prompt } = eventsPromptOf([child, work], "http://127.0.0.1:3101");

      // Act
      const [message] = messagesOf([user(prompt, typed)]);

      // Assert
      expect(message?.received?.text.startsWith(`1. Child ${CHILD} · state job-done`)).toBe(true);
      expect(message?.received?.text).toContain("2. Work the person handed you through Selo Ops\n   Work: Ajoute l'export");
      expect(message?.received?.text.endsWith("Choose the rest as your first rule says.")).toBe(true);
      expect(message?.received?.frame.endsWith("Answer the person in French.")).toBe(true);
    });

    it.each([
      ["Adresse de l'API changée", apiUrlPromptOf("http://127.0.0.1:3101")],
      ["Agent réactivé", devAgentResumePromptOf("http://127.0.0.1:3101")],
    ])("gives what its title says when it holds no event, the whole prompt in the frame (%s)", (text, prompt) => {
      // Act
      const [message] = messagesOf([user(prompt, typed)]);

      // Assert
      expect(message?.received).toMatchObject({ text, frame: prompt.trim() });
    });

    it("leaves a title in the middle of the person's text as theirs", () => {
      // Act
      const [message] = messagesOf([user(`Que veut dire « ${EVENTS_TITLE} » ?`, typed)]);

      // Assert
      expect(message?.received).toBeNull();
    });
  });
});
