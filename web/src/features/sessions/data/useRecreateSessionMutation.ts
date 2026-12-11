import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { useQuotaConfirm } from "../ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../ui/usageQuotas.ts";
import { sessionsKeys } from "./sessionsKeys.ts";
import { LaunchFailure } from "./useLaunchSessionMutation.ts";

export type RecreateMode = "rerun" | "continue";

// A quota refusal answers at once, a continuation only once its handover came: past this, the quota let it through.
const QUOTA_ANSWER_MS = 1_000;

// sessions-live FR-182, FR-184: the session archived and started again on the current plugins, rerun or continued from
// its handover; one the quota holds asks first.
export function useRecreateSessionMutation() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  return useMutation({
    // `onWriting`: FR-184's handover asked, once the quota's question is past.
    mutationFn: async ({ id, mode, onWriting }: { id: string; mode: RecreateMode; onWriting?: () => void }) => {
      const send = async (isQuotaOverride: boolean) => {
        const writing = mode === "continue" && onWriting !== undefined ? setTimeout(onWriting, isQuotaOverride ? 0 : QUOTA_ANSWER_MS) : undefined;
        try {
          return await api.POST("/v1/sessions/{id}/recreate", { params: { path: { id } }, body: isQuotaOverride ? { mode, isQuotaOverride } : { mode } });
        } finally {
          clearTimeout(writing);
        }
      };
      const { data, error } = await sendAskingQuota(send, askQuota);
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
