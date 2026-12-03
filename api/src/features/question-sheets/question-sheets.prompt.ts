import { z } from "zod";
import { ANSWER_OPENERS, type PointInput } from "./question-sheets.points.js";
import type { SheetPoint } from "./question-sheets.table.js";

// `question-sheet` BR-02, BR-03: the request for a sheet, and the fixed shape read back.

// `session` BR-29: one argument of `claude`, as an events prompt.
export const SHEET_PROMPT_MAX = 20_000;
export const SHEET_FENCE = "question-sheet";
const REQUEST_TITLE = "Selo Ops : fiche de questions à préparer";

// `session` BR-10: a prompt of the sheet, never the session's request.
export const isSheetPrompt = (text: string) => [REQUEST_TITLE, ...ANSWER_OPENERS].some((opener) => text.startsWith(opener));

export const SHEET_LIMITS = { points: 100, title: 200, text: 4000 } as const;
const shapeSchema = z.object({
  sheetId: z.string(),
  points: z
    .array(
      z.object({
        number: z.string().regex(/^[DQ][1-9]\d{0,2}$/),
        title: z.string().trim().min(1).max(SHEET_LIMITS.title),
        context: z.string().trim().min(1).max(SHEET_LIMITS.text),
        proposal: z.string().trim().max(SHEET_LIMITS.text).nullish().transform((p) => p || null),
        sessionId: z.string().nullish().transform((id) => id || null),
      }),
    )
    .max(SHEET_LIMITS.points),
});

export type ParsedSheet = { points: PointInput[] } | { reason: string };

// The first thing wrong, as the page says it.
function reasonOf(issue: z.core.$ZodIssue, json: unknown): string {
  const [root, index, field] = issue.path;
  if (root !== "points") return root === "sheetId" ? "L’identifiant de la fiche manque." : "La fiche n’a pas la forme attendue.";
  if (typeof index !== "number") return issue.code === "too_big" ? `La fiche dépasse ${String(SHEET_LIMITS.points)} points.` : "La liste des points manque.";
  const raw = (json as { points: unknown[] }).points[index];
  const point = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const label = typeof point.number === "string" && field !== "number" ? point.number.slice(0, 10) : `Point ${String(index + 1)}`;
  const names: Record<string, string> = { number: "le numéro", title: "le titre", context: "le contexte", proposal: label.startsWith("D") ? "la décision" : "la recommandation", sessionId: "la session" };
  const name = names[String(field)];
  if (name === undefined) return `${label} : le point n’a pas la forme attendue.`;
  const value = point[String(field)];
  if (value == null || (typeof value === "string" && value.trim() === "")) return `${label} : ${name} manque.`;
  if (issue.code === "too_big") return `${label} : ${name} dépasse ${String(issue.maximum)} caractères.`;
  return `${label} : ${name} est illisible.`;
}

// `body`: the fenced block's content. `subSessions`: the sheet's session's own, by id, with their names. `removed`: the
// numbers no point may take again (`question-sheet` BR-07).
export function parseSheet(body: string | undefined, { sheetId, subSessions, removed }: { sheetId: string; subSessions: ReadonlyMap<string, string>; removed: ReadonlySet<string> }): ParsedSheet {
  if (body === undefined) return { reason: "La réponse ne contient pas de fiche." };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { reason: "Le bloc de la fiche n’est pas un JSON valide." };
  }
  const parsed = shapeSchema.safeParse(json);
  if (!parsed.success) return { reason: reasonOf(parsed.error.issues[0]!, json) };
  if (parsed.data.sheetId !== sheetId) return { reason: "L’identifiant n’est pas celui de cette fiche." };
  const seen = new Set<string>();
  const points: PointInput[] = [];
  for (const { number, sessionId, ...texts } of parsed.data.points) {
    if (seen.has(number)) return { reason: `${number} : le numéro est en double.` };
    if (removed.has(number)) return { reason: `${number} : ce numéro a déjà servi à un point retiré.` };
    if (number.startsWith("D") && texts.proposal === null) return { reason: `${number} : la décision manque.` };
    if (sessionId !== null && !subSessions.has(sessionId)) return { reason: `${number} : la session nommée n’est pas une sous-session.` };
    seen.add(number);
    points.push({ number, ...texts, sourceSessionId: sessionId, sourceSessionName: sessionId === null ? null : (subSessions.get(sessionId) ?? null) });
  }
  return { points };
}

// A point as the session wrote it, never what the person did on it.
export const sourcePointOf = (p: SheetPoint) => ({ number: p.number, title: p.title, context: p.context, proposal: p.proposal, sessionId: p.sourceSessionId });

// Past it, the sub-sessions are read in the list, so that the prompt stays within its bound.
const SUB_SESSIONS_MAX = 40;
const cutName = (name: string) => name.replace(/\s+/g, " ").slice(0, 120);

export function sheetRequestOf({
  sheetId,
  requestId,
  sessionId,
  apiUrl,
  points,
  subSessions,
}: {
  sheetId: string;
  requestId: string;
  sessionId: string;
  apiUrl: string;
  points: SheetPoint[];
  subSessions: ReadonlyMap<string, string>;
}): string {
  const active = points.filter((p) => p.presence === "active");
  const withdrawn = points.filter((p) => p.presence === "withdrawn");
  const removed = points.filter((p) => p.presence === "removed").map((p) => p.number);
  const children = [...subSessions];
  const lines = [
    REQUEST_TITLE,
    "",
    `Sheet ${sheetId}, request ${requestId}. The person reads your decisions and your open questions as a checklist in Selo Ops and answers there. Prepare that sheet, and nothing else:`,
    "- Start no work, write or edit no file, run no command that changes anything, start no session, commit nothing, settle nothing. Ask nothing through your question tool. A commit you proposed that the person has not settled: propose it again in this reply, exactly as before.",
    "- « D{n} »: every decision you took or propose that the person may want to check. « Q{n} »: every question still open between you and them. Leave out nothing they have not settled yet; invent nothing. Each point stands alone: its context tells what they need to choose without rereading the conversation.",
    "- Write every text in French, plain words, safe Markdown, no HTML; names, paths and commands as they are.",
    `- Your reply holds one fenced block \`\`\`${SHEET_FENCE} with one JSON object, nothing else in the block, its fences at the start of a line, keys in English:`,
    `  {"sheetId": "${sheetId}", "points": [{"number": "D1", "title": "Horaires de retrait", "context": "La boulangerie ouvre à 6 h 30.", "proposal": "Retrait de 7 h à 19 h.", "sessionId": null}, {"number": "Q1", "title": "Afficher les recettes de saison ?", "context": "12 recettes ne se vendent qu’une partie de l’année.", "proposal": null, "sessionId": null}]}`,
    `  "number": D or Q, then 1 to 999, each once. "title": ${String(SHEET_LIMITS.title)} characters at most. "context": required, ${String(SHEET_LIMITS.text)} at most. "proposal": the decision of a D, required; your recommendation on a Q, null without one; ${String(SHEET_LIMITS.text)} at most. "sessionId": null for a point of your own. ${String(SHEET_LIMITS.points)} points at most. Selo Ops reads that block: a missing key, another id or another shape is a sheet it cannot read. The points live in the block alone, never repeated around it.`,
  ];
  if (children.length > 0) {
    lines.push(
      `- Gather the open questions and decisions to check of your sub-sessions too, each such point with its session's id as "sessionId". Read them through Selo Ops, read-only, with curl: GET ${apiUrl}/v1/sessions/{id} and GET ${apiUrl}/v1/sessions/{id}/conversation (its \`before\` to page back); send them nothing. Your sub-sessions:`,
      ...children.slice(0, SUB_SESSIONS_MAX).map(([id, name]) => `  - ${id} « ${cutName(name)} »`),
    );
    if (children.length > SUB_SESSIONS_MAX) lines.push(`  - and the others GET ${apiUrl}/v1/sessions lists with "parentId" "${sessionId}", not archived`);
  }
  if (points.length > 0) {
    lines.push(
      "- This sheet exists: give it whole again. Copy a point that did not change exactly, number and texts alike; change one only when its content changed; leave out one that no longer stands; a new one takes a number never used.",
    );
    if (removed.length > 0) lines.push(`- Numbers never to use again: ${removed.join(", ")}.`);
    if (withdrawn.length > 0) lines.push(`- Points you left out earlier, to give again only if they stand again, under the same number: ${withdrawn.map((p) => p.number).join(", ")}.`);
  }
  const head = lines.join("\n");
  if (active.length === 0) return head;
  // What fits in the prompt; the others read at an address that serves the session's own text only.
  const rest = (left: string[]) => (left.length === 0 ? "" : `\nThe others (${left.join(", ")}): GET ${apiUrl}/v1/sessions/${sessionId}/question-sheet/source with curl, the sheet's points as you wrote them.`);
  const inline: string[] = [];
  let prompt = `${head}\n\nThe current points:`;
  const numbers = active.map((p) => p.number);
  for (const p of active) {
    const next = `${prompt}\n${JSON.stringify(sourcePointOf(p))}`;
    if (next.length + rest(numbers.slice(inline.length + 1)).length > SHEET_PROMPT_MAX) break;
    prompt = next;
    inline.push(p.number);
  }
  return `${prompt}${rest(numbers.slice(inline.length))}`;
}
