import { createHash } from "node:crypto";
import { z } from "zod";
import { argLengthOf, FIRST_PROMPT_MAX } from "../launches/launches.prompt.js";
import type { ConversationMessage, ConversationPart } from "../sessions/sessions.schema.js";
import type { SheetDiscussion, SheetMessage } from "./question-sheets.discussions.table.js";
import { SHEET_PROMPT_MAX } from "./question-sheets.prompt.js";
import type { SheetPoint } from "./question-sheets.table.js";

// `question-sheet` BR-10, BR-11: a discussion's prompts, the conclusions read back and its thread as the person sees it, no I/O.

// `question-sheet` BR-13: opens every prompt of a discussion, so that its session is known before it is recorded.
const TITLE = "Selo Ops : discussion de la fiche";
export const discussionTitleOf = (discussionId: string) => `${TITLE} ${discussionId}`;
const OPENING = new RegExp(`^${TITLE} ([0-9a-f-]{36})`);
export const discussionIdOf = (request: string): string | null => OPENING.exec(request)?.[1] ?? null;

const CONCLUSION_FENCE = "question-sheet-conclusion";
// `question-sheet` BR-06: a conclusion accepted becomes the person's text.
const CONCLUSION_MAX = 2000;
const conclusionSchema = z.object({
  discussionId: z.string(),
  conclusions: z.array(z.object({ number: z.string(), text: z.string().trim().min(1).max(CONCLUSION_MAX) })).min(1),
});

export type ParsedConclusions = { conclusions: { number: string; text: string }[] } | { reason: string };

// `isAllowed`: the points this discussion may conclude on.
export function parseConclusions(body: string, discussionId: string, isAllowed: (number: string) => boolean): ParsedConclusions {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { reason: "Le bloc de la conclusion n’est pas un JSON valide." };
  }
  const parsed = conclusionSchema.safeParse(json);
  if (!parsed.success) return { reason: "La conclusion n’a pas la forme attendue." };
  if (parsed.data.discussionId !== discussionId) return { reason: "L’identifiant n’est pas celui de cette discussion." };
  const numbers = parsed.data.conclusions.map((c) => c.number);
  if (new Set(numbers).size < numbers.length) return { reason: "Un point a deux conclusions." };
  const stranger = numbers.find((n) => !isAllowed(n));
  return stranger === undefined ? { conclusions: parsed.data.conclusions } : { reason: `${stranger.slice(0, 10)} : ce point n’est pas dans cette discussion.` };
}

// What a discussion is told of a point.
const lineOf = (p: SheetPoint) =>
  JSON.stringify({ number: p.number, title: p.title, context: p.context, proposal: p.proposal, personAgreed: p.isAgreed, personText: p.text, ...(p.presence === "withdrawn" ? { isWithdrawnByTheSession: true } : {}) });
export const signatureOf = (p: SheetPoint) => createHash("sha1").update(lineOf(p)).digest("base64");

const instructionsOf = ({ discussionId, sessionId, apiUrl, isMain }: { discussionId: string; sessionId: string; apiUrl: string; isMain: boolean }): string =>
  `Selo Ops' discussion instructions: session ${sessionId} prepared a question sheet, its decisions « D{n} » and its open questions « Q{n} »; the person discusses ${isMain ? "the whole sheet" : "some of its points"} with you before they answer it.
- You only read and search: the project's files, and the web when the question needs it. Never write or edit a file, never start a session, never commit, never run a command that changes anything, never send that session anything.
- Read what you miss through Selo Ops, read-only, with curl: GET ${apiUrl}/v1/sessions/${sessionId}/question-sheet (the sheet, the person's answers included) and GET ${apiUrl}/v1/sessions/${sessionId}/conversation (the session's conversation, its \`before\` to page back).
- Answer in French, in safe Markdown, no HTML, short: the answer first. The person settles, never you.
- Once the person and you agree on a point, or they ask for it, propose its conclusion: one fenced block \`\`\`${CONCLUSION_FENCE} with one JSON object, nothing else in the block, its fences at the start of a line, keys in English:
  {"discussionId": "${discussionId}", "conclusions": [{"number": "Q1", "text": "Ne pas afficher les recettes hors saison."}]}
  "text": the answer as the person would give it to the session, in French, ${String(CONCLUSION_MAX)} characters at most, complete on its own. ${isMain ? "Any point of the sheet, but one the person discusses apart" : "Only the points of this discussion"}, each once; a later conclusion replaces the earlier one. Selo Ops shows it to the person to accept: never repeat it around the block.`;

// `question-sheet` BR-10: the person's text, then `points`, those the session was not told or that changed since, the most
// needed first; what does not fit is read through Selo Ops.
export function discussionPromptOf({
  discussionId,
  sessionId,
  apiUrl,
  isMain,
  message,
  points,
  removed,
  isFirst,
}: {
  discussionId: string;
  // The sheet's session.
  sessionId: string;
  apiUrl: string;
  isMain: boolean;
  message: Pick<SheetMessage, "id" | "text" | "numbers">;
  points: SheetPoint[];
  // The numbers it was told of that the session took back since.
  removed: string[];
  isFirst: boolean;
}): string {
  const max = isFirst ? FIRST_PROMPT_MAX : SHEET_PROMPT_MAX;
  const head = [
    `${discussionTitleOf(discussionId)}, message ${message.id}`,
    isFirst ? instructionsOf({ discussionId, sessionId, apiUrl, isMain }) : "The discussion instructions still hold: read only, never write a file, commit nor start a session.",
    `The person's message${message.numbers.length === 0 ? "" : `, about ${message.numbers.join(", ")}`}:\n${message.text}`,
    ...(removed.length === 0 ? [] : [`No longer on the sheet: ${removed.join(", ")}.`]),
  ].join("\n\n");
  if (points.length === 0) return head;
  const rest = (left: SheetPoint[]) => (left.length === 0 ? "" : `\nThe others (${left.map((p) => p.number).join(", ")}): GET ${apiUrl}/v1/sessions/${sessionId}/question-sheet with curl.`);
  let prompt = `${head}\n\n${isFirst ? "The points, with the person's answers so far:" : "The points new to you or changed since the last message:"}`;
  for (const [i, p] of points.entries()) {
    const next = `${prompt}\n${lineOf(p)}`;
    if (argLengthOf(next + rest(points.slice(i + 1))) > max) return prompt + rest(points.slice(i));
    prompt = next;
  }
  return prompt;
}

const BLOCK = new RegExp(String.raw`^\`\`\`${CONCLUSION_FENCE}[ \t]*\r?\n([\s\S]*?)\r?\n\`\`\`[ \t]*$`, "gm");
export const conclusionBlocksOf = (m: ConversationMessage): string[] =>
  m.role === "claude" ? m.parts.flatMap((p) => (p.kind === "text" ? [...p.text.matchAll(BLOCK)].map((b) => b[1] ?? "") : [])) : [];

// A long prompt may read as a paste.
export const holdsMessage = (m: ConversationMessage, id: string) => m.role === "person" && m.parts.some((p) => (p.kind === "text" || p.kind === "pasted") && p.text.includes(id));

export type ThreadMessage = ConversationMessage & { messageIds: string[]; numbers: string[]; unreadable: string | null };

// sessions-live FR-171: the person's own text and its points, Selo Ops' frame and the conclusions it read left out; a
// block it could not read stays as text (BR-11).
export function threadMessageOf(m: ConversationMessage, discussion: Pick<SheetDiscussion, "id" | "messages" | "unreadable">): ThreadMessage {
  const own = discussion.messages.filter((x) => holdsMessage(m, x.id));
  if (own.length > 0) {
    return { ...m, parts: own.map((x) => ({ kind: "text", text: x.text })), messageIds: own.map((x) => x.id), numbers: [...new Set(own.flatMap((x) => x.numbers))], unreadable: null };
  }
  const unreadable = discussion.unreadable.find((u) => u.offset === m.offset)?.reason ?? null;
  const strip = (text: string) => text.replace(BLOCK, (block, body: string) => ("reason" in parseConclusions(body, discussion.id, () => true) ? block : "")).trim();
  const parts =
    m.role === "person" || unreadable !== null
      ? m.parts
      : m.parts.flatMap((p): ConversationPart[] => {
          if (p.kind !== "text") return [p];
          const text = strip(p.text);
          return text === "" ? [] : [{ ...p, text }];
        });
  return { ...m, parts, messageIds: [], numbers: [], unreadable };
}
