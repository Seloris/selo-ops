import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { actionFailureOf } from "./actionFailure.ts";
import { withoutQuotaWait, type Session } from "./sessionView.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-254: « Ne pas reprendre », the resume after the quota's reset given up.
export function useCancelQuotaWaitMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.DELETE("/v1/sessions/{id}/quota-wait", { params: { path: { id } } });
      if (error !== undefined) throw actionFailureOf(error);
    },
    // At once: the list read again takes seconds on a busy machine.
    onSuccess: (_data, id) =>
      queryClient.setQueryData<{ sessions: Session[] }>(sessionsKeys.list(), (list) => (list === undefined ? list : { ...list, sessions: withoutQuotaWait(list.sessions, id) })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
