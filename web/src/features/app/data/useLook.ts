import { useEffect, useState } from "react";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { doneEndsAt, lookOf, type Look } from "./desktop.ts";

// app FR-24, FR-25: the app icon's look from the sessions, read on every page, the tab in front or not; the browser tab's
// icon shows its simplified drawing (public/favicon-{look}.svg).
export function useLook(): Look {
  const { data } = useSessionsQuery({ inBackground: true });
  // The clock moves only when « terminé » ends, with no new read: a read brings its sessions' own update times.
  const [now, setNow] = useState(Date.now);
  const look = data === undefined ? "idle" : lookOf(data.sessions, now);
  const endsAt = data === undefined ? null : doneEndsAt(data.sessions, now);
  useEffect(() => {
    if (endsAt === null) return;
    const id = window.setTimeout(() => setNow(Date.now()), endsAt - Date.now());
    return () => window.clearTimeout(id);
  }, [endsAt]);
  useEffect(() => {
    document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute("href", `/favicon-${look}.svg`);
  }, [look]);
  return look;
}
