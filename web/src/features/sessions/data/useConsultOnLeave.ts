import { useEffect, useRef } from "react";
import { api } from "../../../api/client.ts";
import { doneRunOf } from "./consultation.ts";
import type { Session } from "./sessionView.ts";

type Shown = { id: string; runId: string };

// sessions-live FR-111, `session` BR-40: once the person leaves a detail that showed a child's run in « Job done » (closed,
// another session opened, the page left), that run is consulted; the watch archives the child on its next tick. A failed
// call is dropped: the child stays listed, for the person to archive.
export function useConsultOnLeave(selectedId: string | null, selected: Session | null) {
  const shown = useRef<Shown | null>(null);
  const pending = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const doneRun = selected !== null && selected.id === selectedId ? doneRunOf(selected) : null;
  useEffect(() => {
    if (selectedId !== null && doneRun !== null) shown.current = { id: selectedId, runId: doneRun };
  }, [selectedId, doneRun]);
  useEffect(() => {
    // StrictMode's simulated unmount mounts the same detail again at once: its send, a tick later, is cancelled here.
    if (pending.current !== null && pending.current.id === selectedId) {
      clearTimeout(pending.current.timer);
      pending.current = null;
    }
    return () => {
      const left = shown.current;
      if (left === null || left.id !== selectedId) return;
      const timer = setTimeout(() => {
        if (pending.current?.timer === timer) pending.current = null;
        if (shown.current === left) shown.current = null;
        void api.PUT("/v1/sessions/{id}/consulted", { params: { path: { id: left.id } }, body: { runId: left.runId } });
      }, 0);
      pending.current = { id: left.id, timer };
    };
  }, [selectedId]);
}
