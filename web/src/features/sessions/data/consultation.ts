import type { Session } from "./sessionView.ts";

// sessions-live FR-111, `session` BR-40: the run a child's detail shows in « Job done », consulted once the person leaves it;
// the API archives so only a child its parent named. A landing or a session landed, « Tour terminé » too: `session` BR-119.
export const doneRunOf = (s: Session): string | null => {
  const isLandingOrLanded = s.isLanding || s.landedBy !== null;
  const isRead = s.state === "job-done" ? s.parentId !== null || isLandingOrLanded : s.state === "turn-ended" && isLandingOrLanded;
  return isRead && !s.isArchived ? s.runId : null;
};
