import { useSearchParams } from "react-router";
import { workbenchParams } from "../ui/workbenchView.ts";
import type { Tab } from "../ui/workbenchView.ts";

// `workbench` FR-01: the Atelier opens over the page where the person is, in the address's `?atelier=` (the other
// parameters of the page kept); the app shell shows it, whatever the page.
export function useOpenWorkbench() {
  const [, setParams] = useSearchParams();
  return (projectId: string, tab: Tab, entry?: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const [key, value] of Object.entries(workbenchParams(projectId, tab, entry))) next.set(key, value);
      if (entry === undefined || tab === "queue") next.delete("entry");
      next.delete("idea");
      if (entry === undefined || tab !== "queue") next.delete("task");
      return next;
    });
}

export function useCloseWorkbench() {
  const [, setParams] = useSearchParams();
  return () =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      for (const key of ["atelier", "tab", "entry", "idea", "task"]) next.delete(key);
      return next;
    });
}
