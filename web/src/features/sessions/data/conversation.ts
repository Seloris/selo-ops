import type { components } from "../../../api/schema.d.ts";

export type Conversation = components["schemas"]["Conversation"];
export type ConversationMessage = components["schemas"]["ConversationMessage"];
export type ConversationPart = ConversationMessage["parts"][number];
export type ReceivedMessage = NonNullable<ConversationMessage["received"]>;

// sessions-live FR-68: the older pages read once and the live page read again, as one thread, oldest first. A message's
// offset in the transcript is its key: a message two pages hold shows once.
export function joinMessages(pages: readonly (readonly ConversationMessage[] | undefined)[]): ConversationMessage[] {
  const byOffset = new Map<number, ConversationMessage>();
  for (const page of pages) for (const message of page ?? []) byOffset.set(message.offset, message);
  return [...byOffset.values()].sort((a, b) => a.offset - b.offset);
}
