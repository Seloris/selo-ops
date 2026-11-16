import { describe, expect, it } from "vitest";
import { isSameKey, keyBytes } from "./notifications.ts";

describe("push keys", () => {
  it("reads a base64url key as its bytes", () => {
    expect([...keyBytes("_-8A")]).toEqual([255, 239, 0]);
  });

  it("tells a subscription made with the same key from one made with another", () => {
    expect(isSameKey(keyBytes("_-8A").buffer, "_-8A")).toBe(true);
    expect(isSameKey(keyBytes("AAAA").buffer, "_-8A")).toBe(false);
    expect(isSameKey(null, "_-8A")).toBe(false);
  });
});
