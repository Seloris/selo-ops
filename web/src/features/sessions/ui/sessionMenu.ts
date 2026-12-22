import { isAlwaysPinned, isLaunch, type Session } from "../data/sessionView.ts";
import { nextCommand } from "./sessionText.ts";

// sessions-live FR-231: a research whose newest question is « Répondu » and not sent to the dev agent yet.
export const isDevelopable = (s: Pick<Session, "researchQuestion">) => s.researchQuestion !== null && s.researchQuestion.developedAt === null;

// sessions-live FR-165: what the context menu of a session's row or card holds, in groups a separator splits. Pure: no React.
export type SessionMenuAction = "next" | "develop" | "reply" | "pin" | "rename" | "note" | "clearNote" | "open" | "copyId" | "copyResume" | "recreate" | "recreateContinue" | "guidedReview" | "archive" | "unarchive";

// `isOutdated`: using a selo plugin « En retard » (FR-39), recreated on the plugins installed now (FR-182, FR-184).
export function sessionMenuOf(s: Pick<Session, "flow" | "isArchived" | "canArchive" | "nextAction" | "nextSteps" | "isBugMonitor" | "isDevAgent" | "isOrchestrator" | "isLanding" | "isResearch" | "isRecette" | "researchQuestion" | "guidedLaunch" | "note">, isOutdated = false): SessionMenuAction[][] {
  // FR-80: a launch the export has not seen yet has none of them.
  if (isLaunch(s)) return [];
  // FR-245: right before « Archiver », or « Désarchiver ».
  const guided = s.guidedLaunch === null ? [] : ["guidedReview" as const];
  const groups: SessionMenuAction[][] = [
    [...(nextCommand(s) ? ["next" as const] : []), ...(isDevelopable(s) ? ["develop" as const] : []), "reply", ...(isAlwaysPinned(s) ? [] : ["pin" as const]), "rename", "note", ...(s.note ? ["clearNote" as const] : []), "open"],
    ["copyId", "copyResume"],
    s.canArchive ? [...(isOutdated && !s.isOrchestrator && !s.isDevAgent && !s.isBugMonitor && !s.isLanding && !s.isResearch && !s.isRecette ? ["recreate" as const, "recreateContinue" as const] : []), ...guided, "archive"] : s.isArchived ? [...guided, "unarchive"] : guided,
  ];
  return groups.filter((group) => group.length > 0);
}
