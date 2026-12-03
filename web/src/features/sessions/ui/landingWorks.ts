import { isFinished, isOpen, type FullSession, type Session } from "../data/sessionView.ts";
import { titleText } from "./sessionText.ts";

export type LandingWork = Session["landingWorks"][number];
export type LandingStep = LandingWork["step"];
type Ticket = { id: number; title: string };

// sessions-live FR-156: a worktree a landing lands, as its sub-row shows it: its work's title (its ticket's, else its
// session's, else the worktree's name), its ticket number, its work's session when listed (archived included), and when
// its merge started: the landing's start for the first, the merge of the one before it for the next (the landing goes
// on at once), none for one still waiting or whose predecessor's commit time is unknown.
export interface WorkView extends LandingWork {
  title: string;
  ticket: number | null;
  session: Session | null;
  startedAt: string | null;
  // FR-164: its session is the one open in the centre, its own row hidden by this landing.
  isSelected?: boolean;
}

export function workViewsOf(landing: Session, sessions: readonly Session[], ticketOf: (sessionId: string) => Ticket | null): WorkView[] {
  return landing.landingWorks.map((w, i) => {
    const session = w.sessionId === null ? null : (sessions.find((s) => s.id === w.sessionId) ?? null);
    const ticket = w.sessionId === null ? null : ticketOf(w.sessionId);
    const before = landing.landingWorks[i - 1];
    const startedAt = w.step === "waiting" ? null : i === 0 ? landing.createdAt : (before?.commit?.at ?? null);
    return { ...w, title: ticket?.title ?? (session === null ? w.worktree : titleText(session)), ticket: ticket?.id ?? null, session, startedAt };
  });
}

export const mergedCount = (works: readonly LandingWork[]) => works.filter((w) => w.step === "merged").length;

// `session` BR-63: a landing that ended: closed, « Job done », « Tour terminé » or « Arrêtée ».
export const isLandingEnded = (s: Pick<Session, "isClosed" | "state">) => s.isClosed || s.state === "job-done" || s.state === "turn-ended" || s.state === "stopped";

const STILL_LANDING = new Set<LandingStep>(["waiting", "merging", "conflict"]);

// sessions-live FR-157: the running landing a session's work waits in or is merged by, with its progress; null once its
// work is merged or left, or when no landing runs for it.
export function mergeHintOf(s: Session, sessions: readonly Session[]): { landing: Session; merged: number; total: number } | null {
  const landing = sessions.find((l) => l.isLanding && !isLandingEnded(l) && l.landingWorks.some((w) => w.sessionId === s.id && STILL_LANDING.has(w.step)));
  return landing === undefined ? null : { landing, merged: mergedCount(landing.landingWorks), total: landing.landingWorks.length };
}

// sessions-live FR-164: the open sessions whose own row a running landing shown in the list hides (its sub-row stands for
// them), each with that landing's id; one that waits on the person or works again keeps its row. A landing shows when
// `matchesView` holds it (the filters, the search), unless its parent does too and `isFolded` (its children hidden).
export function hiddenWorksOf(sessions: readonly Session[], matchesView: (s: Session) => boolean, isFolded: (parent: Session) => boolean): Map<string, string> {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const hidden = new Map<string, string>();
  for (const landing of sessions) {
    if (!landing.isLanding || landing.isArchived || isLandingEnded(landing) || !matchesView(landing)) continue;
    const parent = landing.parentId === null ? undefined : byId.get(landing.parentId);
    if (parent !== undefined && isOpen(parent) && matchesView(parent) && isFolded(parent)) continue;
    for (const { sessionId } of landing.landingWorks) {
      const s = sessionId === null ? undefined : byId.get(sessionId);
      if (s !== undefined && isOpen(s) && isFinished(s) && s.attention === null) hidden.set(s.id, landing.id);
    }
  }
  return hidden;
}

// sessions-live FR-164: the list without them, their children not archived lifted to the nearest parent not hidden.
export function withoutHidden(sessions: readonly Session[], hidden: ReadonlyMap<string, string>): Session[] {
  const parentOf = new Map(sessions.map((s) => [s.id, s.parentId]));
  const shownParentOf = (s: Session) => {
    let id = s.parentId;
    // Bounded, so that a loop of parents (never written by Selo Ops) ends.
    for (let i = 0; i < hidden.size && id !== null && hidden.has(id); i += 1) id = parentOf.get(id) ?? null;
    return id;
  };
  return sessions.filter((s) => !hidden.has(s.id)).map((s) => (s.isArchived || s.parentId === null || !hidden.has(s.parentId) ? s : { ...s, parentId: shownParentOf(s) }));
}

// sessions-live FR-158: one event of a landing's timeline, oldest first; `at` null for what is still to come.
export type LandingEvent =
  | { kind: "start"; at: string; isTrain: boolean; count: number }
  | { kind: "begin" | "conflict" | "upcoming"; at: string | null; work: WorkView; isNow: boolean }
  | { kind: "merged"; at: string | null; work: WorkView }
  | { kind: "later"; at: string | null; work: WorkView }
  | { kind: "release"; at: string | null; sha: string; version: string }
  | { kind: "upcomingRelease"; version: string | null }
  | { kind: "end"; at: string; outcome: "done" | "stopped" | "failed"; merged: number; later: number; durationMs: number; error: string | null };

// sessions-live FR-158: the landing's start, each worktree's start, its conflict (a wait on the person's answer in the
// trail while it was the one landing; an event the data does not hold is left out, never guessed), its landing commit or
// why it was left for later, then a train's release commit and the end, or what is still to come while it runs.
export function landingTimelineOf(landing: FullSession, works: readonly WorkView[]): LandingEvent[] {
  const isEnded = isLandingEnded(landing);
  const isTrain = works.length > 1;
  const endEntry = [...landing.trail].reverse().find((e) => e.phase === landing.state);
  const endAt = endEntry?.at ?? landing.updatedAt;
  const events: LandingEvent[] = [{ kind: "start", at: landing.createdAt, isTrain, count: works.length }];
  for (const w of works) {
    if (w.step === "waiting") {
      events.push({ kind: "upcoming", at: null, work: w, isNow: false });
      continue;
    }
    if (w.step === "later" && w.startedAt === null) {
      events.push({ kind: "later", at: endAt, work: w });
      continue;
    }
    if (w.startedAt !== null) events.push({ kind: "begin", at: w.startedAt, work: w, isNow: w.step === "merging" });
    // Read only within a known window (the one being merged runs till now): a wait outside it is another worktree's.
    const isNow = w.step === "merging" || w.step === "conflict";
    const until = w.commit?.at ?? (w.step === "later" ? endAt : null);
    const from = w.startedAt;
    const asked = from === null || (until === null && !isNow) ? undefined : landing.trail.find((e) => e.phase === "awaiting-answer" && e.at >= from && (until === null || e.at <= until));
    if (asked !== undefined) events.push({ kind: "conflict", at: asked.at, work: w, isNow: w.step === "conflict" });
    if (w.step === "merged") events.push({ kind: "merged", at: w.commit?.at ?? null, work: w });
    if (w.step === "later") events.push({ kind: "later", at: endAt, work: w });
  }
  if (landing.landingRelease !== null) {
    const { at, sha, version } = landing.landingRelease;
    events.push({ kind: "release", at, sha, version });
  } else if (isTrain && !isEnded) {
    events.push({ kind: "upcomingRelease", version: landing.landingVersion?.version ?? null });
  }
  if (isEnded) {
    const later = works.filter((w) => w.step === "later").length;
    const outcome = landing.state === "stopped" && landing.error !== null ? "failed" : later > 0 ? "stopped" : "done";
    events.push({ kind: "end", at: endAt, outcome, merged: mergedCount(works), later, durationMs: Math.max(0, Date.parse(endAt) - Date.parse(landing.createdAt)), error: landing.error });
  }
  return events;
}
