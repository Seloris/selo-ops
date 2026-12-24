import { appendFileSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createConversationReader } from "../../src/features/sessions/sessions.conversation.js";
import { ValidationError } from "../../src/shared/errors.js";

// `session` BR-27, sessions-live FR-67 to FR-70: the reader on jsonl fixtures in a temporary folder, never a real ~/.claude.

const dir = mkdtempSync(join(tmpdir(), "selo-ops-conversation-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let fileCount = 0;
const toLine = (l: unknown) => (typeof l === "string" ? l : JSON.stringify(l));
const transcript = (lines: unknown[], tail = "") => {
  fileCount += 1;
  const path = join(dir, `t-${fileCount}.jsonl`);
  writeFileSync(path, lines.map(toLine).join("\n") + "\n" + tail);
  return path;
};

const AT = "2026-01-01T09:00:00.000Z";
const prompt = (content: unknown, extra: Record<string, unknown> = {}) => ({ type: "user", timestamp: AT, message: { role: "user", content }, ...extra });
const toolResult = () => prompt([{ type: "tool_result", tool_use_id: "t1", content: "a long output" }]);
const assistant = (id: string, block: unknown, extra: Record<string, unknown> = {}) => ({
  type: "assistant",
  timestamp: AT,
  message: { id, model: "claude-opus-5-5", role: "assistant", content: [block] },
  ...extra,
});
const text = (value: string) => ({ type: "text", text: value });
const thinking = (value: string) => ({ type: "thinking", thinking: value, signature: "sig" });
const tool = (name: string, input: Record<string, unknown>) => ({ type: "tool_use", id: `t-${name}`, name, input });

const reader = createConversationReader();
const read = (path: string, query: { before?: number; from?: number } = {}) => {
  const page = reader.read(path, query);
  if (page === null) throw new Error("unavailable");
  return page;
};

// `dev-agent` BR-15: what a dev agent's successor is told of its questions and of its last turn.
describe("conversation marks", () => {
  const ask = (id: string, ...questions: string[]) => assistant(`m-${id}`, { type: "tool_use", id, name: "AskUserQuestion", input: { questions: questions.map((question) => ({ question, header: "", options: [] })) } });
  const result = (id: string, content: unknown, toolUseResult?: unknown) => prompt([{ type: "tool_result", tool_use_id: id, content }], toolUseResult === undefined ? {} : { toolUseResult });
  const stopped = (id: string, stop: string | null) => ({ type: "assistant", message: { id, model: "claude-opus-5-5", role: "assistant", content: [text("Fait")], stop_reason: stop } });
  const askedIn = (lines: unknown[]) => reader.marks(transcript(lines), 0)?.asked.map(({ question, answer }) => [question, answer]);

  it("gives each question with its answer, from what Claude Code records or the result's text alone", () => {
    expect(
      askedIn([
        ask("t1", "Quel nom ?", "Où ?"),
        result("t1", "Your questions have been answered: …", { questions: [], answers: { "Quel nom ?": "tag", "Où ?": ["Liste", "Détail"] } }),
        ask("t2", "Quand ?", "Qui ?"),
        result("t2", [{ type: "text", text: 'Your questions have been answered: "Quand ?"="Le "soir". Ou demain", "Qui ?"="Moi". You can now continue with these answers in mind.' }]),
      ]),
    ).toEqual([["Quel nom ?", "tag"], ["Où ?", "Liste, Détail"], ["Quand ?", 'Le "soir". Ou demain'], ["Qui ?", "Moi"]]);
  });

  it("gives no answer to a question with none, refused, cut by its process's end or asked by a subagent", () => {
    expect(askedIn([ask("t1", "Quel nom ?"), toolResult()])).toEqual([["Quel nom ?", null]]);
    expect(askedIn([ask("t2", "Quel nom ?"), result("t2", "The user doesn't want to proceed with this tool use.", "Error")])).toEqual([["Quel nom ?", null]]);
    expect(askedIn([ask("t2", "Quel nom ?"), result("t2", "[Tool call interrupted: the session ended")])).toEqual([["Quel nom ?", null]]);
    expect(askedIn([{ ...ask("t3", "Quel nom ?"), isSidechain: true }])).toEqual([]);
  });

  it("gives where the last turn that ended did, never at a tool call, a cut reply or Claude Code's own message", () => {
    // Arrange
    const lines = [prompt("Go"), stopped("a", "end_turn"), prompt("Encore"), stopped("b", "tool_use"), stopped("c", null), { ...stopped("d", "stop_sequence"), message: { ...stopped("d", "stop_sequence").message, model: "<synthetic>" } }];

    // Act
    const marks = reader.marks(transcript(lines), 0);

    // Assert
    expect(marks).toEqual({ asked: [], endedAt: Buffer.byteLength(`${toLine(lines[0])}\n`) });
    expect(reader.marks(transcript([prompt("Go")]), 0)?.endedAt).toBeNull();
    expect(reader.marks(join(dir, "missing.jsonl"), 0)).toBeNull();
  });
});

describe("conversation reader", () => {
  it("gives a person's prompt with its time and line breaks", () => {
    // Arrange
    const path = transcript([prompt("Fix the build\nthen the tests")]);

    // Act
    const { messages, before } = read(path);

    // Assert
    expect(messages).toEqual([{ offset: 0, role: "person", at: AT, parts: [{ kind: "text", text: "Fix the build\nthen the tests" }], received: null }]);
    expect(before).toBeNull();
  });

  it("gives another session's message as a prompt, its origin named", () => {
    // Arrange
    const path = transcript([prompt("Another Claude session sent a message:\n<cross-session-message>Do it</cross-session-message>", { isMeta: true, origin: { kind: "peer", name: "sibling", body: "Do it" } })]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages).toMatchObject([{ offset: 0, role: "person", at: AT, parts: [{ kind: "text", text: "Message de la session « sibling » :\nDo it" }], received: { kind: "session", sender: "sibling", text: "Do it" } }]);
  });

  it("gives a slash command as typed and hides its expanded skill", () => {
    // Arrange
    const path = transcript([
      prompt("<command-message>selo-flow:pilot</command-message>\n<command-name>/selo-flow:pilot</command-name>\n<command-args>add a due date</command-args>"),
      prompt([text("Base directory for this skill: …\n# Pilot")], { isMeta: true }),
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages.map((m) => m.parts)).toEqual([[{ kind: "text", text: "/selo-flow:pilot add a due date" }]]);
  });

  it("gives a paste as its own part, between the text around it", () => {
    // Arrange
    const path = transcript([prompt('Look at this\n\n<pasted_content id="p1">\nline 1\nline 2\nline 3\n</pasted_content>\n\nThanks')]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages[0]?.parts).toEqual([
      { kind: "text", text: "Look at this" },
      { kind: "pasted", text: "line 1\nline 2\nline 3" },
      { kind: "text", text: "Thanks" },
    ]);
  });

  it("gives an image as an image part and drops Claude Code's wrappers around a prompt", () => {
    // Arrange
    const path = transcript([prompt([{ type: "image", source: { type: "base64", data: "AAAA" } }, text("<system-reminder>Be brief</system-reminder>\nWhat is it?")])]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages[0]?.parts).toEqual([{ kind: "image" }, { kind: "text", text: "What is it?" }]);
  });

  describe("attachments (`session` BR-55)", () => {
    const attachmentsDir = join(dir, "attachments");
    const IMAGE_ID = "5b7d2c1e-8f3a-4e6b-9c0d-1a2b3c4d5e6f";
    const PDF_ID = "9e8f7a6b-5c4d-4e3f-8a2b-1c0d9e8f7a6b";

    it("turns each reference to a file of the attachments folder into an attachment part, after the text", () => {
      // Arrange
      const path = transcript([prompt(`Regarde ça\n\n[attached: ${join(attachmentsDir, IMAGE_ID, "capture.png")}] [attached: ${join(attachmentsDir, PDF_ID, "facture d’octobre.pdf")}]`)]);

      // Act
      const page = createConversationReader(attachmentsDir).read(path, {});

      // Assert
      expect(page?.messages[0]?.parts).toEqual([
        { kind: "text", text: "Regarde ça" },
        { kind: "attachment", id: IMAGE_ID, name: "capture.png", isImage: true },
        { kind: "attachment", id: PDF_ID, name: "facture d’octobre.pdf", isImage: false },
      ]);
    });

    it("leaves a reference to a path outside the attachments folder as text", () => {
      // Arrange
      const foreign = `Regarde [attached: ${join(dir, "elsewhere", IMAGE_ID, "capture.png")}]`;
      const path = transcript([prompt(foreign)]);

      // Act
      const page = createConversationReader(attachmentsDir).read(path, {});

      // Assert
      expect(page?.messages[0]?.parts).toEqual([{ kind: "text", text: foreign }]);
    });
  });

  it("never gives as messages the tool results nor what Claude Code writes in the person's name", () => {
    // Arrange
    const path = transcript([
      toolResult(),
      prompt("<task-notification><task-id>a1</task-id><summary>Agent done</summary></task-notification>"),
      prompt("<local-command-stdout>Model set</local-command-stdout>"),
      prompt("This session continues a previous one.", { isCompactSummary: true }),
      prompt("Shown in the transcript only", { isVisibleInTranscriptOnly: true }),
      prompt("[Request interrupted by user for tool use]"),
      prompt("A subagent's task", { isSidechain: true }),
      assistant("m-side", text("A subagent's answer"), { isSidechain: true }),
      { type: "assistant", timestamp: AT, message: { id: "m-syn", model: "<synthetic>", content: [text("No response requested.")] } },
      { type: "attachment", timestamp: AT },
      "{ not json",
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages).toEqual([]);
  });

  it("groups a reply's lines by message id, its text and each tool call's target in order, its thinking hidden", () => {
    // Arrange
    const path = transcript([
      prompt("Go"),
      assistant("m1", thinking("")),
      assistant("m1", text("Reading first.")),
      assistant("m1", tool("Read", { file_path: "api/src/app.ts" })),
      toolResult(),
      assistant("m1", tool("Bash", { command: "npm test\n--watch", description: "Run tests" })),
      assistant("m1", tool("Grep", { pattern: "createApp", path: "api" })),
      assistant("m1", tool("WebFetch", { url: "https://example.test/doc" })),
      assistant("m1", tool("Agent", { description: "Review the work", prompt: "…" })),
      assistant("m1", tool("Skill", { skill: "selo-flow:review" })),
      assistant("m1", tool("TodoWrite", { todos: [] })),
      assistant("m1", { type: "server_tool_use", id: "s1", name: "advisor", input: {} }),
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages).toHaveLength(2);
    expect(messages[1]?.role).toBe("claude");
    expect(messages[1]?.parts).toEqual([
      { kind: "text", text: "Reading first." },
      { kind: "tool", name: "Read", target: "api/src/app.ts" },
      { kind: "tool", name: "Bash", target: "npm test" },
      { kind: "tool", name: "Grep", target: "createApp" },
      { kind: "tool", name: "WebFetch", target: "https://example.test/doc" },
      { kind: "tool", name: "Agent", target: "Review the work" },
      { kind: "tool", name: "Skill", target: "selo-flow:review" },
      { kind: "tool", name: "TodoWrite", target: null },
      { kind: "tool", name: "advisor", target: null },
    ]);
  });

  // `session` BR-27: a Selo Ops tool's call gives the child or ticket it acts on, first line only.
  it("gives each Selo Ops tool call's target: the child first, a ticket's number, a landing's worktrees, nothing for a preview", () => {
    // Arrange
    const CHILD = "5a6e3d92-81bf-4c07-9e2a-d4f1b0c87e36";
    const call = (name: string, input: Record<string, unknown>) => assistant("m1", tool(`mcp__plugin_selo-flow_selo-ops__${name}`, input));
    const path = transcript([
      prompt("Go"),
      call("launch_child", { projectId: "p", folder: "C:/p", command: "/selo-flow:pilot x", title: "x", name: "Filtre des tags" }),
      call("reply_child", { childId: CHILD, runId: "r", prompt: "Oui\net ensuite" }),
      call("answer_wait", { childId: CHILD, stamp: "s", behavior: "allow" }),
      call("update_ticket", { ticketId: 12, status: "done" }),
      call("create_ticket", { type: "dev", title: "Export CSV" }),
      call("land", { worktrees: ["tag-filter", "size-guide", "dark-mode"] }),
      call("clean_worktrees", {}),
      call("list_children", {}),
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages[1]?.parts.map((p) => (p.kind === "tool" ? p.target : null))).toEqual([
      "Filtre des tags",
      `${CHILD} Oui`,
      `${CHILD} allow`,
      "#12",
      "Export CSV",
      "tag-filter +2",
      null,
      null,
    ]);
  });

  it("shows a reply's plain thinking when it has neither text nor tool call, never beside a tool call, and drops an empty one", () => {
    // Arrange
    const path = transcript([
      prompt("Hi"),
      assistant("m1", thinking("Hello! What should we build?")),
      prompt("Run it"),
      assistant("m2", thinking("I will run the tests.")),
      assistant("m2", tool("Bash", { command: "npm test" })),
      prompt("Again"),
      assistant("m3", thinking("")),
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages.map((m) => [m.role, m.parts])).toEqual([
      ["person", [{ kind: "text", text: "Hi" }]],
      ["claude", [{ kind: "text", text: "Hello! What should we build?" }]],
      ["person", [{ kind: "text", text: "Run it" }]],
      ["claude", [{ kind: "tool", name: "Bash", target: "npm test" }]],
      ["person", [{ kind: "text", text: "Again" }]],
    ]);
  });

  it("hides the thinking of a reply stopped for a tool call whose call line is not written yet", () => {
    // Arrange
    const reply = (block: unknown) => ({ type: "assistant", timestamp: AT, message: { id: "m1", model: "claude-opus-5-5", stop_reason: "tool_use", content: [block] } });
    const path = transcript([prompt("Run it"), reply(thinking("I will run the tests."))]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages.map((m) => m.role)).toEqual(["person"]);
  });

  it("folds a paste in a slash command's arguments and shows a bash-mode command as typed", () => {
    // Arrange
    const path = transcript([
      prompt('<command-name>/selo-flow:pilot</command-name>\n<command-args>fix this <pasted_content id="p1">\nTypeError: x\n</pasted_content></command-args>'),
      prompt("<bash-input>git status</bash-input>"),
      prompt("<bash-stdout>On branch main</bash-stdout><bash-stderr></bash-stderr>"),
    ]);

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages.map((m) => m.parts)).toEqual([
      [
        { kind: "text", text: "/selo-flow:pilot fix this" },
        { kind: "pasted", text: "TypeError: x" },
      ],
      [{ kind: "text", text: "! git status" }],
    ]);
  });

  it("reads lines longer than a chunk and multi-byte text across the chunks whole", () => {
    // Arrange: tool results of 100 KB between French prompts, 230 prompts so the page cuts inside them
    const big = "é".repeat(50_000);
    const lines = Array.from({ length: 230 }, (_, i) => [
      prompt(`Étape ${i} « déjà vu » 🎉`),
      prompt([{ type: "tool_result", tool_use_id: `t${i}`, content: big }]),
    ]).flat();
    const path = transcript(lines);

    // Act
    const latest = read(path);
    const older = read(path, { before: latest.before ?? -1 });

    // Assert
    expect(latest.messages).toHaveLength(200);
    expect(latest.messages[0]?.parts).toEqual([{ kind: "text", text: "Étape 30 « déjà vu » 🎉" }]);
    expect(latest.messages[199]?.parts).toEqual([{ kind: "text", text: "Étape 229 « déjà vu » 🎉" }]);
    expect(older.messages.map((m) => m.parts[0])).toEqual(Array.from({ length: 30 }, (_, i) => ({ kind: "text", text: `Étape ${i} « déjà vu » 🎉` })));
    expect(older.before).toBeNull();
  });

  it("leaves out a last line still being written", () => {
    // Arrange
    const path = transcript([prompt("Whole")], '{"type":"user","message":{"content":"Half');

    // Act
    const { messages } = read(path);

    // Assert
    expect(messages.map((m) => m.parts[0])).toEqual([{ kind: "text", text: "Whole" }]);
  });

  describe("pages", () => {
    // Long lines, so that the backward reads cut lines in their middle.
    const pad = "x".repeat(900);
    const many = (count: number) => Array.from({ length: count }, (_, i) => [prompt(`Prompt ${i} ${pad}`), assistant(`m${i}`, text(`Reply ${i}`)), assistant(`m${i}`, tool("Read", { file_path: `f${i}.ts` }))]).flat();
    const label = (m: { parts: { kind: string; text?: string }[] }) => (m.parts[0]?.text ?? "").split(" ").slice(0, 2).join(" ");

    it("gives the latest 200 messages whole, then the 200 before the oldest, down to the start", () => {
      // Arrange: 250 prompts, 500 messages
      const path = transcript(many(250));

      // Act
      const latest = read(path);
      const older = read(path, { before: latest.before ?? -1 });
      const oldest = read(path, { before: older.before ?? -1 });

      // Assert
      expect(latest.messages).toHaveLength(200);
      expect(label(latest.messages[0] ?? { parts: [] })).toBe("Prompt 150");
      expect(latest.messages[latest.messages.length - 1]?.parts).toEqual([
        { kind: "text", text: "Reply 249" },
        { kind: "tool", name: "Read", target: "f249.ts" },
      ]);
      expect(latest.before).toBe(latest.messages[0]?.offset);
      expect(label(older.messages[0] ?? { parts: [] })).toBe("Prompt 50");
      expect(older.messages[older.messages.length - 1]?.parts).toHaveLength(2);
      expect(oldest.messages).toHaveLength(100);
      expect(oldest.messages[0]?.offset).toBe(0);
      expect(oldest.before).toBeNull();
    });

    it("gives the oldest message of a page whole when it is a reply of several lines", () => {
      // Arrange: 501 messages, the oldest of the latest 200 is a reply
      const path = transcript([...many(250), prompt("Last")]);

      // Act
      const { messages, before } = read(path);

      // Assert
      expect(messages[0]?.parts).toEqual([
        { kind: "text", text: "Reply 150" },
        { kind: "tool", name: "Read", target: "f150.ts" },
      ]);
      expect(before).toBe(messages[0]?.offset);
    });

    it("gives from an offset every message after it, those written since included", () => {
      // Arrange
      const path = transcript(many(150));
      const first = read(path);
      appendFileSync(path, [prompt("New prompt"), assistant("m-new", text("New reply"))].map(toLine).join("\n") + "\n");

      // Act
      const refreshed = read(path, { from: first.before ?? 0 });

      // Assert
      expect(first.messages).toHaveLength(200);
      expect(refreshed.messages).toHaveLength(202);
      expect(refreshed.messages.slice(0, 200)).toEqual(first.messages);
      expect(refreshed.messages.slice(-2).map((m) => m.parts)).toEqual([[{ kind: "text", text: "New prompt" }], [{ kind: "text", text: "New reply" }]]);
      expect(refreshed.before).toBe(first.before);
    });
  });

  it("refuses an offset that is not at a line start or past the end", () => {
    // Arrange
    const path = transcript([prompt("One"), prompt("Two")]);

    // Act and assert
    expect(() => reader.read(path, { before: 3 })).toThrow(ValidationError);
    expect(() => reader.read(path, { from: 3 })).toThrow(ValidationError);
    expect(() => reader.read(path, { from: 1_000_000 })).toThrow(ValidationError);
  });

  describe("a transcript read again", () => {
    it("is not read while nothing was written, each page and offset apart", () => {
      // Arrange
      const path = transcript([prompt("one"), prompt("two")]);
      const second = read(path).messages[1]?.offset ?? 0;
      const from = read(path, { from: second });
      const whole = read(path);

      // Act
      const again = [read(path), read(path, { from: second })];

      // Assert
      expect(again[0]).toBe(whole);
      expect(again[1]).toBe(from);
      expect([whole.messages.length, from.messages.length]).toEqual([2, 1]);
    });

    it("gives the lines written since, and a rewrite of the same size", () => {
      // Arrange
      const path = transcript([prompt("one")]);
      const texts = () => read(path).messages.flatMap((m) => m.parts.map((p) => (p.kind === "text" ? p.text : "")));
      const first = texts();

      // Act
      appendFileSync(path, `${toLine(prompt("two"))}\n`);
      const grown = texts();
      const { mtimeMs } = statSync(path);
      writeFileSync(path, `${toLine(prompt("six"))}\n${toLine(prompt("ten"))}\n`);
      utimesSync(path, new Date(mtimeMs + 1000), new Date(mtimeMs + 1000));
      const rewritten = texts();

      // Assert
      expect([first, grown, rewritten]).toEqual([["one"], ["one", "two"], ["six", "ten"]]);
    });

    it("is unavailable once its file is gone, whatever was read before", () => {
      // Arrange
      const path = transcript([prompt("one")]);
      read(path);

      // Act
      rmSync(path);

      // Assert
      expect(reader.read(path, {})).toBeNull();
    });

    it("keeps the pages of a few threads only, the one last read among them", () => {
      // Arrange
      const paths = Array.from({ length: 9 }, (_, i) => transcript([prompt(`thread ${String(i)}`)]));
      const pages = paths.map((path) => read(path));

      // Act / Assert
      expect(read(paths[8]!)).toBe(pages[8]);
      expect(read(paths[0]!)).not.toBe(pages[0]);
      expect(read(paths[0]!)).toEqual(pages[0]);
    });
  });

  it("is unavailable when the transcript is missing", () => {
    // Act
    const page = reader.read(join(dir, "missing.jsonl"), {});

    // Assert
    expect(page).toBeNull();
  });
});
