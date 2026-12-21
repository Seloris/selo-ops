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
  );
  saver.listen((state) => states.push(state));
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

  it("sends a text put back as it was saved while another one is on its way", async () => {
    const { saver, sends, settled, last } = setup("a");
    saver.edit("ab");
    saver.flush();
    saver.edit("a");
    saver.flush();
    sends[0]?.resolve();
    await settled();
    expect(sends.map((s) => s.text)).toEqual(["ab", "a"]);
    sends[1]?.resolve();
    await settled();
    expect(last()).toBe("saved");
  });

  it("sends a text put back as it was saved after a failure, the server's text being unknown", async () => {
    const { saver, sends, settled, last } = setup("a");
    saver.edit("ab");
    saver.flush();
    sends[0]?.reject();
    await settled();
    saver.edit("a");
    expect(saver.isSaved()).toBe(false);
    saver.flush();
    expect(sends.map((s) => s.text)).toEqual(["ab", "a"]);
    sends[1]?.resolve();
    await settled();
    expect([last(), saver.isSaved()]).toEqual(["saved", true]);
  });

  it("sends a text put back as it was saved while a save that then fails is on its way, once by itself", async () => {
    const { saver, sends, settled, last } = setup("a");
    saver.edit("ab");
    saver.flush();
    saver.edit("a");
    saver.flush();
    sends[0]?.reject();
    await settled();
    expect(sends.map((s) => s.text)).toEqual(["ab", "a"]);
    sends[1]?.reject();
    await settled();
    expect([sends.length, last(), saver.isSaved()]).toEqual([2, "failed", false]);
    saver.flush();
    sends[2]?.resolve();
    await settled();
    expect([sends[2]?.text, last(), saver.isSaved()]).toEqual(["a", "saved", true]);
  });

  it("keeps the latest text and its state for a field shown again, unsaved until the server took it", async () => {
    const { saver, sends, settled } = setup("a");
    expect([saver.text(), saver.state(), saver.isSaved()]).toEqual(["a", "idle", true]);
    saver.edit("ab");
    saver.flush();
    expect([saver.text(), saver.state(), saver.isSaved()]).toEqual(["ab", "saving", false]);
    sends[0]?.reject();
    await settled();
    expect([saver.text(), saver.state(), saver.isSaved()]).toEqual(["ab", "failed", false]);
    saver.flush();
    sends[1]?.resolve();
    await settled();
    expect([saver.text(), saver.state(), saver.isSaved()]).toEqual(["ab", "saved", true]);
  });

  it("tells its state to the last one listening only", async () => {
    const { saver, sends, states, settled } = setup();
    const heard: ScratchpadState[] = [];
    saver.edit("a");
    saver.flush();
    saver.listen((state) => heard.push(state));
    sends[0]?.reject();
    await settled();
    expect([states, heard]).toEqual([["editing", "saving"], ["failed"]]);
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
