export type Front = "session" | "workbench";

// sessions-live FR-123: the one of the session and the Dashboard Projet that shows; with both open, the address's `front`
// names it, the Dashboard Projet unless it names the session.
export const frontOf = (hasSession: boolean, hasWorkbench: boolean, param: string | null): Front | null =>
  hasSession && hasWorkbench ? (param === "session" ? "session" : "workbench") : hasSession ? "session" : hasWorkbench ? "workbench" : null;
