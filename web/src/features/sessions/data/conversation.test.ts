import { describe, expect, it } from "vitest";
import { joinMessages, type ConversationMessage } from "./conversation.ts";

const message = (offset: number, text = `m${offset}`): ConversationMessage => ({ offset, role: "person", at: null, parts: [{ kind: "text", text }], received: null });

describe("joinMessages", () => {
  it("joins the older pages and the live page oldest first, whatever the order they come in", () => {
    // Arrange
    const live = [message(300), message(400)];
    const older = [message(200), message(250)];
    const oldest = [message(0), message(100)];

    // Act
    const joined = joinMessages([oldest, live, older]);

    // Assert
    expect(joined.map((m) => m.offset)).toEqual([0, 100, 200, 250, 300, 400]);
  });

  it("shows once a message two pages hold, the latest read winning, and skips a page not read yet", () => {
    // Arrange
    const older = [message(100), message(200, "stale")];
    const live = [message(200, "fresh"), message(300)];

    // Act
    const joined = joinMessages([older, undefined, live]);

    // Assert
    expect(joined.map((m) => m.parts[0])).toEqual([
      { kind: "text", text: "m100" },
      { kind: "text", text: "fresh" },
      { kind: "text", text: "m300" },
    ]);
  });
});
