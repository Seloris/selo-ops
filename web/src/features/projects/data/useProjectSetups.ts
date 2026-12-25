import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { readStored } from "../../../shared/lib/storage.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { parsePrefs, PREFS_KEY } from "../../sessions/ui/newSession.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { rememberingQuota } from "../../sessions/ui/usageQuotas.ts";
import { TRUST_STEP_HEADERS } from "../../trust/data/useTrust.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { sendAskingTrust } from "../../trust/ui/trustStep.ts";
import { projectsKeys } from "./projectsKeys.ts";
import { AddProjectFailure } from "./useAddProject.ts";
import { REFRESH_MS } from "./useProjectsQuery.ts";

// projects FR-45, `project` BR-76: the adds followed, newest first, read again with the page.
export function useProjectSetupsQuery() {
  return useQuery({
    queryKey: projectsKeys.setups(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/project-setups");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.setups;
    },
    refetchInterval: REFRESH_MS,
  });
}

// projects FR-46, `project` BR-77: « Reprendre », by the add's id; a new session the quota holds asks first (`session`
// BR-68), one in a folder Claude Code does not trust opens `app` FR-47's step, then goes on. `resuming` holds the adds whose resume is under way, wherever on the page it was clicked.
export function useResumeSetupMutation() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  const { ask: askTrust } = useTrustStep();
  const mutation = useMutation({
    mutationKey: projectsKeys.setupResume,
    mutationFn: async (id: string) => {
      // sessions-live FR-61: « Mode auto » as the « Nouvelle session » window last remembered it.
      const { isAutoMode } = parsePrefs(readStored(PREFS_KEY));
      const sendOnce = rememberingQuota(askQuota);
      const { data, error } = await sendAskingTrust(
        () =>
          sendOnce((isQuotaOverride) =>
            api.POST("/v1/project-setups/{id}/resume", { params: { path: { id } }, body: isQuotaOverride ? { isAutoMode, isQuotaOverride } : { isAutoMode }, headers: TRUST_STEP_HEADERS }),
          ),
        askTrust,
      );
      if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    // A refusal too: the setup may have moved. Awaited, so that the step shown is the new one at once.
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: projectsKeys.setups() }), queryClient.invalidateQueries({ queryKey: sessionsKeys.list() })]),
  });
  const resuming = new Set(useMutationState({ filters: { mutationKey: projectsKeys.setupResume, status: "pending" }, select: (m) => m.state.variables as string }));
  return { ...mutation, resuming };
}

// projects FR-47, FR-48: « Retirer » and « Terminer »: the add forgotten, its folder and its session as they are.
export function useRemoveSetupMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error, response } = await api.DELETE("/v1/project-setups/{id}", { params: { path: { id } } });
      if (!response.ok) throw new Error(problemMessage(error));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: projectsKeys.setups() }),
  });
}
