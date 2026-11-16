import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { Spawn } from "../../src/shared/claude.js";
import { createClaudeScreenReader, renderScreen, SCREEN_TAIL, ScreenError } from "../../src/features/sessions/sessions.screen.js";

// `session` BR-34: a CLI session's screen, read through `claude logs` on a fake child process (never the real `claude`),
// and rendered as plain text laid out as on the terminal.

const ESC = "\x1b";

describe("renderScreen", () => {
  it("turns a cursor-forward or an erase of n columns into n spaces, 1 with no count", () => {
    expect(renderScreen(`a${ESC}[134Cb`)).toBe(`a${" ".repeat(134)}b`);
    expect(renderScreen(`a${ESC}[5Xb`)).toBe("a     b");
    expect(renderScreen(`a${ESC}[Cb${ESC}[Xc`)).toBe("a b c");
  });

  it("removes colours and every other sequence: OSC, private modes, charset and lone escapes", () => {
    expect(renderScreen(`${ESC}[38;5;174m✻${ESC}[39m ${ESC}[1mClaude${ESC}[22m${ESC}[0m`)).toBe("✻ Claude");
    expect(renderScreen(`${ESC}]0;title\x07${ESC}[?25l${ESC}(Bok${ESC}]8;;https://x${ESC}\\link${ESC}`)).toBe("oklink");
  });

  it("takes the first absolute move as the row it starts on, and drops it", () => {
    expect(renderScreen(`${ESC}[48;3Hhello`)).toBe("hello");
  });

  it("starts a new line for a move to a later row, indented to its column, and drops a move back", () => {
    expect(renderScreen(`${ESC}[1;1Htop${ESC}[3;5Hdown${ESC}[2;1Hback`)).toBe("top\n\n    downback");
  });

  it("counts the line ends already written when it moves to a later row", () => {
    expect(renderScreen(`${ESC}[1;1Hone\r\ntwo${ESC}[3;1Hthree`)).toBe("one\ntwo\nthree");
  });

  it("reads CRLF as a line end, drops a lone CR, the spaces closing a line and the blank lines around the text", () => {
    expect(renderScreen(`\r\n\nline one   \r\nline\rtwo${ESC}[20X\n\n`)).toBe("line one\nlinetwo");
  });

  it("gives an empty text for a screen with nothing on it", () => {
    expect(renderScreen(`${ESC}[2J${ESC}[1;1H${ESC}[80X\r\n`)).toBe("");
  });
});

function fakeChild() {
  const emitter = new EventEmitter();
  Object.assign(emitter, { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true });
  const child = emitter as unknown as ChildProcessWithoutNullStreams;
  return { child, out: child.stdout as PassThrough, err: child.stderr as PassThrough };
}

function readerWith(child: ChildProcessWithoutNullStreams, timeoutMs?: number) {
  const calls: Parameters<Spawn>[] = [];
  const spawn: Spawn = (...args) => {
    calls.push(args);
    return child;
  };
  const env = { CLAUDECODE: "1", PATH: "x" };
  return { reader: createClaudeScreenReader({ bin: "claude", spawn, env, ...(timeoutMs === undefined ? {} : { timeoutMs }) }), calls };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("createClaudeScreenReader", () => {
  it("runs claude logs with the job id, no shell, outside the session's environment, and gives its output", async () => {
    // Arrange
    const fake = fakeChild();
    const { reader, calls } = readerWith(fake.child);

    // Act
    const read = reader.read("8a34d51d");
    fake.out.write(`${ESC}[32mok${ESC}[0m\n`);
    await flush();
    fake.child.emit("exit", 0);

    // Assert
    await expect(read).resolves.toBe(`${ESC}[32mok${ESC}[0m\n`);
    const [command, args, options] = calls[0] ?? [];
    expect(command).toBe("claude");
    expect(args).toEqual(["logs", "8a34d51d"]);
    expect(options).toMatchObject({ shell: false });
    expect(options?.env).not.toHaveProperty("CLAUDECODE");
  });

  it("keeps the newest 64 KB, from the first escape so that no sequence is cut", async () => {
    // Arrange: 9 characters a line, so the 64 KB tail starts inside a colour sequence.
    const fake = fakeChild();
    const { reader } = readerWith(fake.child);

    // Act
    const read = reader.read("8a34d51d");
    fake.out.write(`${ESC}[32mok!\n`.repeat(10_000));
    await flush();
    fake.child.emit("exit", 0);

    // Assert
    const output = await read;
    expect(output.length).toBeLessThanOrEqual(SCREEN_TAIL);
    expect(output.length).toBeGreaterThan(SCREEN_TAIL - 9);
    expect(output.startsWith(`${ESC}[32mok!\n`)).toBe(true);
    expect(renderScreen(output).split("\n")[0]).toBe("ok!");
  });

  it("fails with claude's words when it exits non-zero", async () => {
    // Arrange
    const fake = fakeChild();
    const { reader } = readerWith(fake.child);

    // Act
    const read = reader.read("8a34d51d");
    fake.err.write("No background session 8a34d51d\n");
    await flush();
    fake.child.emit("exit", 1);

    // Assert
    await expect(read).rejects.toBeInstanceOf(ScreenError);
    await expect(read).rejects.toMatchObject({ message: "No background session 8a34d51d" });
  });

  it("fails when claude is not found", async () => {
    // Arrange
    const fake = fakeChild();
    const { reader } = readerWith(fake.child);

    // Act
    const read = reader.read("8a34d51d");
    fake.child.emit("error", Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }));

    // Assert
    await expect(read).rejects.toBeInstanceOf(ScreenError);
  });

  it("fails when claude does not return in time", async () => {
    // Arrange
    const fake = fakeChild();
    const { reader } = readerWith(fake.child, 20);

    // Act
    const read = reader.read("8a34d51d");

    // Assert
    await expect(read).rejects.toBeInstanceOf(ScreenError);
    await expect(read).rejects.toMatchObject({ message: "timeout" });
  });
});
