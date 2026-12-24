import { useEffect, useRef } from "react";
import type { NotifyChoice } from "../../../shared/lib/flags.ts";
import { useSessionsQuery } from "../../sessions/data/useSessionsQuery.ts";
import { stateLabel } from "../../sessions/ui/sessionText.ts";
import { desktopInvoke, isWorkUnderWay, noticesOf, todoCount, type Look, type SeenStates } from "./desktop.ts";

const invoke = desktopInvoke();

// A refused call (the app's checks, `desktop` BR-01) changes nothing on the page.
const send = (command: string, args: Record<string, unknown>) => void invoke?.(command, args).catch(() => undefined);

// `desktop` FR-05, FR-06: in the desktop app's window, whatever the page, the badge and the look (app FR-24) follow each
// read of the sessions and each change of look,
// and a session entering a state that notifies raises a Windows notification while the window is not in front.
// In a browser: nothing read, nothing sent.
export function useDesktopBridge(choice: NotifyChoice, look: Look) {
  const { data, dataUpdatedAt } = useSessionsQuery({ inBackground: true });
  const seen = useRef<SeenStates | null>(null);

  useEffect(() => {
    if (invoke !== null && data !== undefined) send("set_badge", { count: todoCount(data.sessions), look });
  }, [data, look]);

  // `desktop` BR-07: asked again on each read, a read that changed nothing (the same `data`) included: the app lets Windows
  // sleep once nothing asks any more, a page that died or an API gone included.
  useEffect(() => {
    if (invoke !== null && data !== undefined && isWorkUnderWay(data.sessions, Date.now())) send("keep_awake", {});
  }, [data, dataUpdatedAt]);

  // A new choice on the same list raises nothing: every state is already seen.
  useEffect(() => {
    if (invoke === null || data === undefined) return;
    const { seen: next, raised } = noticesOf(seen.current, data.sessions, choice);
    seen.current = next;
    if (raised.length === 0 || document.hasFocus()) return;
    const projects = new Map(data.projects.map((p) => [p.id, p.name]));
    for (const s of raised) {
      send("notify", { title: `${stateLabel(s)} · ${projects.get(s.projectId) ?? s.projectId}`, body: s.title, url: `/?session=${encodeURIComponent(s.id)}` });
    }
  }, [data, choice]);
}
