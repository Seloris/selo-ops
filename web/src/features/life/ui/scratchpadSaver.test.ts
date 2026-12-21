import { describe, expect, it } from "vitest";
import { createScratchpadSaver, type ScratchpadState } from "./scratchpadSaver.ts";

// A fake server: each send waits until the test settles it.
function setup(saved = "") {
  const sends: { text: string; isLeaving: boolean; resolve: () => void; reject: () => void }[] = [];
  const states: ScratchpadState[] = [];
  const saver = createScratchpadSaver(
    saved,
    (text, isLeaving) =>
      new Promise<void>((resolve, reject) => {
        sends.push({ text, isLeaving, resolve, reject: () => reject(new Error("refused")) });
      }),
    (state) => states.push(state),
  );
  const settled = () => new Promise((r) => setTimeout(r, 0));
  return { saver, sends, states, settled, last: () => states.at(-1) };
}

describe("scratchpad saver", () => {
  it("reads nothing until the first edit, and sends nothing for an unchanged text", () => {
    const { saver, sends, states } = setup("déjà là");
    saver.flush();
    saver.edit("déjà là");
    saver.flush();
    expect(sends).toEqual([]);
    expect(states).toEqual(["editing"]);
  });

  it("saves the text, then reads « Enregistré »", async () => {
    const { saver, sends, settled, last } = setup();
    saver.edit("a");
    saver.flush();
    expect([sends.map((s) => s.text), last()]).toEqual([["a"], "saving"]);
    sends[0]?.resolve();
    await settled();
    expect(last()).toBe("saved");
    saver.flush();
    expect(sends.length).toBe(1);
  });

  it("sends one save at a time, the latest text once the one in flight ends", async () => {
    const { saver, sends, settled, last } = setup();
    saver.edit("a");
    saver.flush();
    saver.edit("ab");
    saver.flush();
    saver.edit("abc");
    saver.flush();
    expect(sends.map((s) => s.text)).toEqual(["a"]);
    sends[0]?.resolve();
    await settled();
    expect([sends.map((s) => s.text), last()]).toEqual([["a", "abc"], "saving"]);
    sends[1]?.resolve();
    await settled();
    expect(last()).toBe("saved");
  });

  it("never reads « Enregistré » for an older text while a newer one waits its delay", async () => {
    const { saver, sends, settled, last } = setup();
    saver.edit("a");
    saver.flush();
    saver.edit("ab");
    sends[0]?.resolve();
    await settled();
    expect(last()).toBe("editing");
  });

  it("after a failure then a newer save, never sends the older text again", async () => {
    const { saver, sends, settled, last } = setup();
    saver.edit("a");
    saver.flush();
    saver.edit("ab");
    saver.flush();
    sends[0]?.reject();
    await settled();
    expect(sends.map((s) => s.text)).toEqual(["a", "ab"]);
    sends[1]?.resolve();
    await settled();
    expect(last()).toBe("saved");
    saver.flush();
    expect(sends.length).toBe(2);
  });

  it("reads « Non enregistré » after a failure and sends the latest text again on the next flush, after two failures too", async () => {
    const { saver, sends, settled, last } = setup();
    saver.edit("a");
    saver.flush();
    sends[0]?.reject();
    await settled();
    expect(last()).toBe("failed");
    saver.flush();
    sends[1]?.reject();
    await settled();
    expect(last()).toBe("failed");
    saver.flush();
    expect(sends.map((s) => s.text)).toEqual(["a", "a", "a"]);
    sends[2]?.resolve();
    await settled();
    expect(last()).toBe("saved");
  });

  it("sends at once on leaving, even while a save is in flight", () => {
    const { saver, sends } = setup();
    saver.edit("a");
    saver.flush();
    saver.edit("ab");
    saver.flush(true);
    expect(sends.map((s) => [s.text, s.isLeaving])).toEqual([
      ["a", false],
      ["ab", true],
    ]);
  });
});
