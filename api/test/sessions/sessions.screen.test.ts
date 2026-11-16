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
  it("moves n columns on a cursor-forward and blanks n on an erase, 1 with no count", () => {
    expect(renderScreen(`a${ESC}[134Cb`)).toBe(`a${" ".repeat(134)}b`);
    expect(renderScreen(`${ESC}[1;1Habcdefgh${ESC}[1;2H${ESC}[5X`)).toBe("a     gh");
    expect(renderScreen(`a${ESC}[Cb`)).toBe("a b");
    expect(renderScreen(`${ESC}[1;1Habc${ESC}[1;2H${ESC}[X`)).toBe("a c");
  });

  it("removes colours and every other sequence: OSC, private modes, charset and lone escapes", () => {
    expect(renderScreen(`${ESC}[38;5;174m✻${ESC}[39m ${ESC}[1mClaude${ESC}[22m${ESC}[0m`)).toBe("✻ Claude");
    expect(renderScreen(`${ESC}]0;title\x07${ESC}[?25l${ESC}(Bok${ESC}]8;;https://x${ESC}\\link${ESC}`)).toBe("oklink");
  });

  it("starts at the row of the first absolute move, at its column, and drops the partial row before it", () => {
    expect(renderScreen(`${ESC}[48;3Hhello`)).toBe("  hello");
    expect(renderScreen(`tail of a row${ESC}[31;1Hrow 31\r\nrow 32`)).toBe("row 31\nrow 32");
  });

  it("places the text at the row and column of each absolute move, blank rows kept between", () => {
    expect(renderScreen(`${ESC}[1;1Htop${ESC}[4;5Hdown${ESC}[2;1Hback${ESC}[1;10Hright`)).toBe("top      right\nback\n\n    down");
  });

  it("keeps only the newest of frames drawn over each other", () => {
    expect(renderScreen(`${ESC}[1;1Hspin 1s${ESC}[2;1Hbox${ESC}[1;1Hspin 2s${ESC}[2;1Hbox`)).toBe("spin 2s\nbox");
    expect(renderScreen(`${ESC}[1;1Hworking for long${ESC}[1;1Hdone${ESC}[K`)).toBe("done");
    expect(renderScreen(`${ESC}[1;1Hold frame${ESC}[2;1Hold box${ESC}[2J${ESC}[1;1Hnew frame`)).toBe("new frame");
  });

  it("counts the line ends written after a move", () => {
    expect(renderScreen(`${ESC}[1;1Hone\r\ntwo${ESC}[3;1Hthree`)).toBe("one\ntwo\nthree");
  });

  it("reads CRLF as a line end, a lone CR as the row's start, and drops the spaces closing a line and the blank lines around the text", () => {
    expect(renderScreen(`\r\n\nline one   \r\n12345\rab${ESC}[20C\n\n`)).toBe("line one\nab345");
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
