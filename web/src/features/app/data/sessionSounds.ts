import type { SoundId, SoundSettings } from "../../../shared/lib/sounds.ts";
import { isAlwaysPinned, isClosedToValidate, isOpen, isResuming, stateOf, type Session, type ShownState } from "../../sessions/data/sessionView.ts";

// app FR-33: which sessions ring, and with which event. Pure: no React, no audio.

export type SoundEvent = "waiting" | "review" | "failed";

// C1 (`session` BR-83): a review waiting rings, a « Terminé » never.
const EVENT_OF: Partial<Record<ShownState, SoundEvent>> = {
  "awaiting-review": "review",
  stopped: "failed",
  "start-blocked": "failed",
};

// `session` BR-61: whatever the session asks of the person (a question, a permission, a commit, proposals) rings
// « waiting » until marked read, then nothing. A stop Selo Ops made (`session` BR-26) is the person's own, never a failure;
// a project's agents ring only when they wait on the person, as they count only for « question » in the app icon (app FR-24).
export function soundEventOf(s: Session): SoundEvent | null {
  if (s.attention !== null) return s.attention.isRead ? null : "waiting";
  const event = EVENT_OF[stateOf(s)] ?? null;
  if (event === "failed" && s.isStopped) return null;
  return isAlwaysPinned(s) ? null : event;
}

export type SeenEvents = Map<string, SoundEvent | null>;

// As `noticesOf` (app FR-15, `desktop` FR-06): the first read is a baseline, so that a reload or a page opened late rings
// nothing; then a session rings once when it enters one of the three events: a move between two states of the same event
// (a question, then a permission) rings no more, and a session marked read rings again only for a later ask.
export function soundsOf(previous: SeenEvents | null, sessions: Session[]): { seen: SeenEvents; raised: { session: Session; event: SoundEvent }[] } {
  const listed = sessions.filter((s) => (isOpen(s) || isClosedToValidate(s)) && !isResuming(s));
  const events = new Map(listed.map((s): [string, SoundEvent | null] => [s.id, soundEventOf(s)]));
  // Merged, never replaced: a session missing from one read keeps its last event.
  const seen: SeenEvents = new Map([...(previous ?? []), ...events]);
  if (previous === null) return { seen, raised: [] };
  const raised = listed.flatMap((session) => {
    const event = events.get(session.id) ?? null;
    return event === null || previous.get(session.id) === event ? [] : [{ session, event }];
  });
  return { seen, raised };
}

// app FR-33: the one sound a read plays, the most important event first (waiting, review, failed), none under
// « Ne pas déranger », for an event switched off, or for the session the person is looking at.
export function soundToPlay(raised: { session: Session; event: SoundEvent }[], sounds: SoundSettings, watchedId: string | null): SoundId | null {
  if (sounds.quiet || sounds.volume === 0) return null;
  const events = new Set(raised.filter(({ session, event }) => session.id !== watchedId && sounds[event].on).map(({ event }) => event));
  const event = (["waiting", "review", "failed"] as const).find((e) => events.has(e));
  return event === undefined ? null : sounds[event].sound;
}
