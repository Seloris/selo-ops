import type { Session } from "./sessionView.ts";

// sessions-live FR-111, `session` BR-40: the run a child's detail shows in « Job done », consulted once the person leaves it;
// the API keeps only a child its parent named.
export const doneRunOf = (s: Session): string | null => (s.parentId !== null && s.state === "job-done" && !s.isArchived ? s.runId : null);
