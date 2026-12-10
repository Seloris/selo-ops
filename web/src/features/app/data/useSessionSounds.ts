import { useEffect, useEffectEvent, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";
import { playSound, unlockSoundsOnGesture, type SoundSettings } from "../../../shared/lib/sounds.ts";
import { readStored, writeStored } from "../../../shared/lib/storage.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { soundsOf, soundToPlay, type SeenEvents, type SoundEvent } from "./sessionSounds.ts";
import type { Session } from "../../sessions/data/sessionView.ts";
import { frontOf } from "../../sessions/ui/detailSwitch.ts";

// The tab that rings: the one focused last, so that several open tabs ring once.
// shortcut: localStorage is per origin, so the desktop window and a browser tab on another address can both ring, and a
// ringer killed without `pagehide` (a crash) leaves the other tabs silent until one gets the focus; a server-side claim
// with a heartbeat would be needed to go below that.
const RINGER_KEY = "selo-ops/app/sound-ringer";
// Not crypto.randomUUID: it exists only in a secure context, and the page may be served over plain HTTP.
const tabId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

// app FR-33: on every page, a session entering an event rings in this tab once, while the tab is the one focused last,
// never for the session whose detail the person is looking at.
export function useSessionSounds(sounds: SoundSettings | undefined) {
  const { data } = useSessionsQuery({ inBackground: true });
  const seen = useRef<SeenEvents | null>(null);
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  // sessions-live FR-123: beside the Dashboard Projet (or the « Serveur » window, FR-179), the detail is in front only while `front` names it.
  const watchedId = pathname === "/" && frontOf(params.has("session"), params.has("atelier") || params.has("serveur"), params.get("front")) === "session" ? params.get("session") : null;

  useEffect(() => {
    unlockSoundsOnGesture();
    const claim = () => writeStored(RINGER_KEY, tabId);
    if (document.hasFocus() || readStored(RINGER_KEY) === null) claim();
    const release = () => {
      if (readStored(RINGER_KEY) === tabId) writeStored(RINGER_KEY, null);
    };
    window.addEventListener("focus", claim);
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("focus", claim);
      window.removeEventListener("pagehide", release);
    };
  }, []);

  // Settings and address read at the time of the ring: a new address or new settings never replay an event already seen.
  const ring = useEffectEvent((raised: { session: Session; event: SoundEvent }[]) => {
    if (sounds === undefined) return;
    // Checked when about to ring, not when claimed: two tabs claiming at once still ring once.
    const ringer = readStored(RINGER_KEY);
    if (ringer !== null && ringer !== tabId) return;
    // The ringer closed and no tab focused since: a visible tab takes over, a hidden one stays silent.
    if (ringer === null) {
      if (document.visibilityState !== "visible") return;
      writeStored(RINGER_KEY, tabId);
    }
    const sound = soundToPlay(raised, sounds, document.hasFocus() ? watchedId : null);
    if (sound !== null) playSound(sound, sounds.volume);
  });

  useEffect(() => {
    if (data === undefined) return;
    const { seen: next, raised } = soundsOf(seen.current, data.sessions);
    seen.current = next;
    if (raised.length > 0) ring(raised);
  }, [data]);
}
