import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { readStored } from "../../../shared/lib/storage.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { parsePrefs, PREFS_KEY } from "../../sessions/ui/newSession.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { sendAskingQuota, type QuotaHold } from "../../sessions/ui/usageQuotas.ts";
import { settingsKeys } from "../../settings/data/settingsKeys.ts";
import { askOnce, updateAll, updateErrorText, type UpdateOutcome } from "../ui/seloUpdate.ts";
import { projectsKeys } from "./projectsKeys.ts";

interface Update {
  projectId: string;
  // `session` BR-68: the quota's question, asked once for « Tout mettre à jour ».
  ask: (hold: QuotaHold) => Promise<boolean>;
}

// `project` BR-44: a project's update session, for one project or several in turn; `starting` holds the projects whose
// start is under way, wherever on the page it was clicked.
export function useSeloUpdate() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  const { mutateAsync } = useMutation({
    mutationKey: projectsKeys.seloUpdate,
    mutationFn: async ({ projectId, ask }: Update): Promise<UpdateOutcome> => {
      // sessions-live FR-61: « Mode auto » as the « Nouvelle session » window last remembered it.
      const { isAutoMode } = parsePrefs(readStored(PREFS_KEY));
      const { data, error } = await sendAskingQuota(
        (isQuotaOverride) => api.POST("/v1/projects/{id}/selo-update", { params: { path: { id: projectId } }, body: isQuotaOverride ? { isAutoMode, isQuotaOverride } : { isAutoMode } }),
        ask,
      );
      return error !== undefined ? { refusal: updateErrorText(error.code ?? null, problemMessage(error)) } : { sessionId: data.sessionId };
    },
    // A refusal too: the versions or the session it names may have moved. Awaited, so that the link takes the button's place at once.
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: settingsKeys.pluginVersions }), queryClient.invalidateQueries({ queryKey: sessionsKeys.list() })]),
  });
  const starting = new Set(useMutationState({ filters: { mutationKey: projectsKeys.seloUpdate, status: "pending" }, select: (m) => (m.state.variables as Update).projectId }));
  // The API out of reach is a refusal as any other: a start never rejects.
  const send = (projectId: string, ask: Update["ask"]): Promise<UpdateOutcome> =>
    mutateAsync({ projectId, ask }).catch((error: unknown) => ({ refusal: updateErrorText(null, error instanceof Error ? error.message : "") }));
  return {
    starting,
    start: (projectId: string) => send(projectId, askQuota),
    startAll: (projects: { id: string }[], onOutcome: (projectId: string, outcome: UpdateOutcome) => void) => {
      const ask = askOnce(askQuota);
      return updateAll(projects, ({ id }) => send(id, ask), onOutcome);
    },
  };
}
