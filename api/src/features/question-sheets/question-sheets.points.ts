import type { PointAnswer, SheetPoint } from "./question-sheets.table.js";

// The rules of a sheet's points (`question-sheet` BR-05 to BR-09), no I/O: statuses, updates, send marks and messages.

// A point as the session's shape gives it, its session's name looked up.
export interface PointInput {
  number: string;
  title: string;
  context: string;
  proposal: string | null;
  sourceSessionId: string | null;
  sourceSessionName: string | null;
}

export const isDecision = (p: Pick<SheetPoint, "number">) => p.number.startsWith("D");

type Answered = Pick<SheetPoint, "isAgreed" | "isReopened" | "text">;
// What its validation or its text gives, a discussion aside.
function answerStatusOf(p: Answered): "open" | "validated" | "answered" {
  if (p.isReopened) return "open";
  return p.isAgreed ? "validated" : p.text.trim() !== "" ? "answered" : "open";
}
export type PointStatus = ReturnType<typeof answerStatusOf> | "discussed";
export const statusOf = (p: Answered & Pick<SheetPoint, "discussionId">): PointStatus => (p.discussionId === null ? answerStatusOf(p) : "discussed");
export const isTreated = (p: Answered & Pick<SheetPoint, "discussionId">) => p.discussionId === null && answerStatusOf(p) !== "open";

// `question-sheet` BR-09: against the last answer queued, else the last one that went.
export type SendState = "queued" | "sent" | "changed";
export function sendStateOf(p: Pick<SheetPoint, "isAgreed" | "isReopened" | "text" | "sent" | "pending">): SendState | null {
  const queued = p.pending.at(-1);
  const last: PointAnswer | null = queued ?? p.sent;
  if (last === null) return null;
  if (last.isAgreed !== p.isAgreed || last.text !== p.text || answerStatusOf(p) === "open") return "changed";
  return queued === undefined ? "sent" : "queued";
}
const isCarried = (p: SheetPoint) => isTreated(p) && (sendStateOf(p) === "sent" || sendStateOf(p) === "queued");

// `question-sheet` BR-08: what goes by default, a point the session withdrew included when the person treated it.
export const toSend = (points: SheetPoint[]) => points.filter((p) => p.presence !== "removed" && isTreated(p) && !isCarried(p));

// Those the session still has no answer to, once `picked` goes.
export const openNumbersOf = (points: SheetPoint[], picked: ReadonlySet<string> = new Set()) =>
  points.filter((p) => p.presence === "active" && !picked.has(p.number) && !isCarried(p)).map((p) => p.number);

// `question-sheet` BR-07. `existing` holds every number ever used; a removed one never comes in `next` (`parseSheet`).
// `discussed`: the numbers a discussion carried or concluded on, kept when the session drops them.
export function mergeUpdate(sessionId: string, existing: SheetPoint[], next: PointInput[], at: string, discussed: ReadonlySet<string> = new Set()): SheetPoint[] {
  const isFirst = existing.length === 0;
  const before = new Map(existing.map((p) => [p.number, p]));
  const kept = next.map((input, position): SheetPoint => {
    const old = before.get(input.number);
    if (old === undefined) {
      return { sessionId, ...input, position, presence: "active", previous: null, isNew: !isFirst, text: "", isAgreed: false, isReopened: false, discussionId: null, sent: null, pending: [] };
    }
    const status = answerStatusOf(old);
    const point: SheetPoint = { ...old, ...input, position, presence: "active", isNew: old.isNew && statusOf(old) === "open" };
    if (old.title === input.title && old.context === input.context && old.proposal === input.proposal) return point;
    if (status === "open") return { ...point, previous: old.previous === null ? null : { ...old.previous, at } };
    // Its answer was to the old text: never read as already sent to the new one.
    return { ...point, previous: { title: old.title, context: old.context, proposal: old.proposal, at, status }, isAgreed: false, isReopened: true, sent: null, pending: [] };
  });
  const named = new Set(next.map((p) => p.number));
  const dropped = existing
    .filter((p) => !named.has(p.number))
    .map((p, i): SheetPoint => {
      const isTouched = p.text.trim() !== "" || p.isAgreed || p.previous !== null || p.sent !== null || p.pending.length > 0 || discussed.has(p.number);
      return { ...p, position: next.length + i, presence: p.presence === "removed" || !isTouched ? "removed" : "withdrawn" };
    });
  return [...kept, ...dropped];
}

// `question-sheet` BR-08, BR-14: the message's first words, which also tell it from the person's requests (`session` BR-10).
const ALL = "Toutes les réponses.";
const PARTIAL = "Réponses partielles. Restent ouverts : ";
const CLOSING = "Fiche close.";
export const ANSWER_OPENERS = [ALL, PARTIAL, CLOSING] as const;

const answerLines = (p: SheetPoint) => {
  const source = p.sourceSessionId === null ? "" : ` (session « ${p.sourceSessionName ?? p.sourceSessionId} », ${p.sourceSessionId})`;
  const text = p.text.trim();
  return `${p.number} · ${p.title}${source}${p.presence === "withdrawn" ? " (retiré de ta fiche)" : ""} : ${p.isAgreed ? "d’accord" : "réponse"}${text === "" ? "" : `\n  ${text.replace(/\r?\n/g, "\n  ")}`}`;
};

export function answersMessageOf(picked: SheetPoint[], openNumbers: string[], isClosing: boolean): string {
  const numbers = openNumbers.join(", ");
  const opener = isClosing
    ? `${CLOSING}${numbers === "" ? "" : ` Sans réponse : ${numbers}. Suis tes recommandations sur ces points ; là où tu n’en as pas, repose la question.`}`
    : numbers === ""
      ? ALL
      : `${PARTIAL}${numbers}. Avance sur ce que ces réponses débloquent, ne tranche pas le reste.`;
  const relay = picked.some((p) => p.sourceSessionId !== null) ? ["Transmets à chaque session nommée les réponses de ses points, telles quelles."] : [];
  return [[opener, ...relay].join("\n"), ...picked.map(answerLines)].join("\n\n");
}
