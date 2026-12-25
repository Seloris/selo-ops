import type { Session, SessionAttention } from "./sessions.schema.js";

// `session` BR-116: the one answer to « waits for its reset »; such a session reads « En cours » wherever its state is read.
export const waitsForReset = (s: Pick<Session, "quotaWait">): boolean => s.quotaWait !== null;

// `session` BR-118: what a session waiting for the app's one instance counts as: a question to the person when they alone can
// free it, else at work.
export const stateOfWait = (wait: NonNullable<Session["instanceWait"]>) => (wait.isForPerson ? ("awaiting-answer" as const) : ("working" as const));

// `session` BR-61: the one rule deciding what a session asks of the person and whether the person marked it read. Pure.

// Where a « J'ai lu » is kept: a wait's stamp, a run (`{session id}:{run id}`, a commit's or a permission's prefixed), a
// research's proposal (`{question id}:{index}`).
export type AttentionStore = "stamps" | "runs" | "proposals";

export interface AttentionKeys {
  kind: SessionAttention["kind"];
  store: AttentionStore;
  keys: string[];
}

export interface AttentionReads {
  stamps: ReadonlySet<string>;
  runs: ReadonlySet<string>;
  proposals: ReadonlySet<string>;
}

// `researcher` BR-05: the states a research's proposals waiting replace.
const VALIDATABLE: ReadonlySet<string> = new Set(["turn-ended", "job-done", "awaiting-commit", "stopped"]);

// What the session asks, and the keys a « J'ai lu » marks: a research's proposals first (they replace its state, closed
// too: `sessions-live` FR-06), then, open only, its waits (a permission among them makes it one), then a question, a
// permission or a commit with no wait, kept by its run so that a new turn is unread again; null when it asks nothing, and
// always once archived.
export function attentionKeysOf(
  s: Pick<Session, "id" | "runId" | "state" | "isResearch" | "isClosed" | "isArchived"> & { waits: readonly Pick<Session["waits"][number], "stamp" | "kind">[]; guidedReview?: Pick<NonNullable<Session["guidedReview"]>, "isWaiting"> | null },
  proposalKeys: readonly string[],
): AttentionKeys | null {
  if (s.isArchived) return null;
  if (s.isResearch && proposalKeys.length > 0 && VALIDATABLE.has(s.state)) return { kind: "proposals", store: "proposals", keys: [...proposalKeys] };
  if (s.isClosed) return null;
  const run = `${s.id}:${s.runId}`;
  if (s.state === "awaiting-answer" || s.state === "awaiting-permission") {
    if (s.waits.length > 0) return { kind: s.waits.some((w) => w.kind === "permission") ? "permission" : "question", store: "stamps", keys: s.waits.map((w) => w.stamp) };
    // A question in the text alone keeps the key it had before this rule, so that a read kept then still holds.
    return s.state === "awaiting-answer" ? { kind: "question", store: "runs", keys: [run] } : { kind: "permission", store: "runs", keys: [`permission:${run}`] };
  }
  if (s.state === "awaiting-commit") return { kind: "commit", store: "runs", keys: [`commit:${run}`] };
  // `session` BR-97: a guided review, kept by its run as a commit is.
  if (s.guidedReview?.isWaiting === true) return { kind: "guided-review", store: "runs", keys: [`guided-review:${run}`] };
  return null;
}

export const attentionOf = (keys: AttentionKeys | null, reads: AttentionReads): SessionAttention | null =>
  keys === null ? null : { kind: keys.kind, isRead: keys.keys.every((k) => reads[keys.store].has(k)) };
