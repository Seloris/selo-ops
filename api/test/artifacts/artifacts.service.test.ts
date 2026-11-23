import { describe, expect, it } from "vitest";
import { isArtifactUrl, isEmbeddable } from "../../src/features/artifacts/artifacts.service.js";
import { CLAUDE_AI_FRAME_POLICY } from "../setup.js";

// sessions-live FR-146: only a claude.ai artifact's address is read, and its headers tell whether a frame may show it.

describe("isArtifactUrl", () => {
  it.each(["https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN", "https://claude.ai/code/artifact/0f1e2d3c-aaaa-bbbb-cccc-123456789abc", "https://claude.ai/artifact/abc/"])(
    "accepts %s",
    (url) => {
      expect(isArtifactUrl(url)).toBe(true);
    },
  );

  it.each([
    "http://claude.ai/artifact/abc",
    "https://claude.ai.evil.com/artifact/abc",
    "https://evil.com/claude.ai/artifact/abc",
    "https://user@claude.ai/artifact/abc",
    "https://claude.ai:8443/artifact/abc",
    "https://claude.ai/chat/abc",
    "https://claude.ai/artifact/abc/../../api",
    "not a url",
  ])("refuses %s", (url) => {
    expect(isArtifactUrl(url)).toBe(false);
  });
});

describe("isEmbeddable", () => {
  it("refuses claude.ai's frame-ancestors policy", () => {
    expect(isEmbeddable(new Headers({ "content-security-policy": CLAUDE_AI_FRAME_POLICY }))).toBe(false);
  });

  it("refuses any X-Frame-Options", () => {
    expect(isEmbeddable(new Headers({ "x-frame-options": "SAMEORIGIN" }))).toBe(false);
  });

  it("accepts frame-ancestors with a wildcard", () => {
    expect(isEmbeddable(new Headers({ "content-security-policy": "default-src 'self'; frame-ancestors *" }))).toBe(true);
  });

  it("accepts a page with neither header", () => {
    expect(isEmbeddable(new Headers({ "content-security-policy": "default-src 'self'" }))).toBe(true);
  });
});
