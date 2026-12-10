import { useSearchParams } from "react-router";
import { workbenchParams } from "../ui/workbenchView.ts";
import type { Tab } from "../ui/workbenchView.ts";

// `workbench` FR-01: the Dashboard Projet opens over the page where the person is, in the address's `?atelier=` (the other
// parameters of the page kept); the app shell shows it, whatever the page. `pr`: a landed PR's detail (FR-27); `ticket`: a
// ticket's detail on the board (FR-48, `sessions-live` FR-145).
export function useOpenWorkbench() {
  const [, setParams] = useSearchParams();
  return (projectId: string, tab: Tab, entry?: string, pr?: string, ticket?: number) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [key, value] of Object.entries(workbenchParams(projectId, tab, entry))) next.set(key, value);
      if (entry === undefined) next.delete("entry");
      if (pr === undefined) next.delete("pr");
      else next.set("pr", pr);
      next.delete("idea");
      next.delete("bug");
      next.delete("todo");
      next.delete("ticket");
      if (ticket !== undefined) next.set("ticket", String(ticket));
      // sessions-live FR-123: opened beside a session, the Dashboard Projet comes to the front; FR-179: in the « Serveur » window's place.
      next.delete("front");
      next.delete("serveur");
      return next;
    });
}

export function useCloseWorkbench() {
  const [, setParams] = useSearchParams();
  return () =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const key of ["atelier", "tab", "entry", "pr", "ticket", "todo", "idea", "bug", "front"]) next.delete(key);
      return next;
    });
}
