import { describe, expect, it } from "vitest";
import { dictationBlock, insertDictation } from "./dictation.ts";

describe("insertDictation", () => {
  it("inserts the text at the cursor, a space before it after a word", () => {
    expect(insertDictation("Corrige le", 10, 10, "bug du menu", null)).toEqual({ value: "Corrige le bug du menu", cursor: 22 });
  });

  it("adds no space at the start, after a space or after a line break", () => {
    expect(insertDictation("", 0, 0, "Bonjour", null)).toEqual({ value: "Bonjour", cursor: 7 });
    expect(insertDictation("Oui ", 4, 4, "merci", null)).toEqual({ value: "Oui merci", cursor: 9 });
    expect(insertDictation("Oui\n", 4, 4, "merci", null)).toEqual({ value: "Oui\nmerci", cursor: 9 });
  });

  it("replaces the selection, the text after it kept", () => {
    expect(insertDictation("Ajoute X ici", 7, 8, "un test", null)).toEqual({ value: "Ajoute un test ici", cursor: 14 });
  });

  it("trims what was heard", () => {
    expect(insertDictation("a", 1, 1, "  b  ", null)).toEqual({ value: "a b", cursor: 3 });
  });

  it("leaves the field as it is when nothing was heard", () => {
    expect(insertDictation("abc", 1, 2, "   ", null)).toEqual({ value: "abc", cursor: 2 });
  });

  it("cuts the text to the field's length limit", () => {
    expect(insertDictation("abc", 3, 3, "defgh", 7)).toEqual({ value: "abc def", cursor: 7 });
    expect(insertDictation("abcdefg", 7, 7, "hij", 7)).toEqual({ value: "abcdefg", cursor: 7 });
  });

  it("counts the replaced selection as room", () => {
    expect(insertDictation("abcdef", 0, 6, "uvwxyz", 6)).toEqual({ value: "uvwxyz", cursor: 6 });
  });
});

describe("dictationBlock", () => {
  it("is null on a secure page with a recorder and a key", () => {
    expect(dictationBlock({ isSecure: true, canRecord: true, hasKey: true })).toBeNull();
  });

  it("says insecure on a page served otherwise, or without a recorder, before the key", () => {
    expect(dictationBlock({ isSecure: false, canRecord: true, hasKey: true })).toBe("insecure");
    expect(dictationBlock({ isSecure: true, canRecord: false, hasKey: false })).toBe("insecure");
  });

  it("says noKey while no key is saved", () => {
    expect(dictationBlock({ isSecure: true, canRecord: true, hasKey: false })).toBe("noKey");
  });
});
