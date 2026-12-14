import { t, type MessageKey } from "../../../shared/lib/i18n/index.ts";
import type { ReflectionProposal, ReflectionSummary } from "../data/useReflection.ts";

// sessions-live FR-212, FR-213, `reflection` BR-05: what a reflection shows. Pure: no React.

// FR-213: the proposals waiting across the project's works.
export const improvementsToValidate = (reflections: readonly Pick<ReflectionSummary, "projectId" | "waitingCount">[], projectId: string) =>
  reflections.reduce((sum, r) => (r.projectId === projectId ? sum + r.waitingCount : sum), 0);

// FR-212: « À valider · {n} » counts what still waits; those settled follow them, in the reflection's order.
export function proposalGroups<P extends Pick<ReflectionProposal, "status">>(proposals: readonly P[]): { waiting: P[]; settled: P[] } {
  return { waiting: proposals.filter((p) => p.status === "waiting"), settled: proposals.filter((p) => p.status !== "waiting") };
}

// BR-05: a « Oui » or « Non » refused, in the page's words by the problem's code, else the API's; one settled already
// (`proposal_settled`) is no failure: the panel reads it again.
const REFUSALS: Record<string, MessageKey> = {
  no_dev_agent: "sessions.reflection.error.noDevAgent",
  selo_ops_unknown: "sessions.reflection.error.seloOpsUnknown",
};
export const reflectionErrorText = (code: string | null, message: string) => {
  const key = code === null ? undefined : REFUSALS[code];
  return key === undefined ? message : t(key);
};
