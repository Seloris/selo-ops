import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { projectsKeys } from "../../projects/data/projectsKeys.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../../sessions/ui/usageQuotas.ts";
import { ticketsKey } from "./useTickets.ts";
import { failureOf, workbenchKeys } from "./useWorkbench.ts";

// `workbench` FR-78 to FR-83, `project` BR-58 to BR-62: what the person does on a branch of « File de test ».
export type TestQueueCall = { action: "test" | "validate" | "abandon" | "merge-untested" | "to-queue"; worktree: string } | { action: "problem"; worktree: string; text: string; attachments: string[] };

function useRefresh(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: workbenchKeys.landings(projectId) }),
      queryClient.invalidateQueries({ queryKey: ticketsKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
      queryClient.invalidateQueries({ queryKey: projectsKeys.list() }),
    ]);
}

// One at a time per project, as the api takes them; it answers once git is done, which may take minutes: the state read
// meanwhile is the queue's own refresh. `session` BR-68: a start held by the quota asks the person first. The answer:
// « Merger sans test » alone says whether its merge started or waits for the checkout.
export function useTestQueueMutation(projectId: string) {
  const askQuota = useQuotaConfirm();
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: async (call: TestQueueCall): Promise<"started" | "queued" | null> => {
      const to = { params: { path: { id: projectId, worktree: call.worktree } } };
      if (call.action === "abandon") {
        const { error } = await api.POST("/v1/projects/{id}/landings/{worktree}/abandon", to);
        if (error !== undefined) throw failureOf(error);
        return null;
      }
      if (call.action === "to-queue") {
        const { error } = await api.PUT("/v1/projects/{id}/landings/{worktree}/test-choice", { ...to, body: { isTested: true } });
        if (error !== undefined) throw failureOf(error);
        return null;
      }
      if (call.action === "merge-untested") {
        const { data, error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/projects/{id}/landings/{worktree}/merge-untested", { ...to, body: { isQuotaOverride } }), askQuota);
        if (error !== undefined) throw failureOf(error);
        return data.landing;
      }
      const { error } = await sendAskingQuota(
        (isQuotaOverride) =>
          call.action === "problem"
            ? api.POST("/v1/projects/{id}/landings/{worktree}/problem", { ...to, body: { text: call.text, attachments: call.attachments, isQuotaOverride } })
            : call.action === "test"
              ? api.POST("/v1/projects/{id}/landings/{worktree}/test", { ...to, body: { isQuotaOverride } })
              : api.POST("/v1/projects/{id}/landings/{worktree}/validate", { ...to, body: { isQuotaOverride } }),
        askQuota,
      );
      if (error !== undefined) throw failureOf(error);
      return null;
    },
    onSettled: refresh,
  });
}

// `workbench` FR-82, `project` BR-63: « C'est fait » on the migrations an abandoned branch left.
export function useMigrationsDoneMutation(projectId: string) {
  const refresh = useRefresh(projectId);
  return useMutation({
    mutationFn: async (branch: string) => {
      const { error } = await api.POST("/v1/projects/{id}/test-queue/migrations-done", { params: { path: { id: projectId } }, body: { branch } });
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: refresh,
  });
}
