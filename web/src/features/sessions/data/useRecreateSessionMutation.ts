import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { useQuotaConfirm } from "../ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../ui/usageQuotas.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { LaunchFailure } from "./useLaunchSessionMutation.ts";

// sessions-live FR-182: the session archived and started again on the current plugins; one the quota holds asks first.
export function useRecreateSessionMutation() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/sessions/{id}/recreate", { params: { path: { id } }, body: isQuotaOverride ? { isQuotaOverride } : {} }), askQuota);
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
