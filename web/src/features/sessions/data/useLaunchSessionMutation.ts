import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { TRUST_STEP_HEADERS } from "../../trust/data/useTrust.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { sendAskingTrust } from "../../trust/ui/trustStep.ts";
import { useQuotaConfirm } from "../ui/QuotaConfirm.tsx";
import { rememberingQuota } from "../ui/usageQuotas.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

export type LaunchSession = components["schemas"]["LaunchSession"];

// sessions-live FR-62: the problem's code tells why the start failed (`cli_launch_off`, `claude_not_found`, `launch_failed`).
export class LaunchFailure extends Error {
  readonly code: string | null;

  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "LaunchFailure";
  }
}

// `session` BR-24: a session started in the background; the export lists it once its first hook runs. `session` BR-68: one
// the quota holds asks the person first, and goes on their yes. `opensTrustStep`: a folder Claude Code does not trust opens
// `app` FR-47's step, then the launch goes on (FR-62); otherwise the refusal stays and the header's notice shows (FR-48).
export function useLaunchSessionMutation({ opensTrustStep = false }: { opensTrustStep?: boolean } = {}) {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  const { ask: askTrust } = useTrustStep();
  return useMutation({
    mutationFn: async ({ projectId, body }: { projectId: string; body: LaunchSession }) => {
      const headers = opensTrustStep ? TRUST_STEP_HEADERS : {};
      const sendOnce = rememberingQuota(askQuota);
      const send = () => sendOnce((isQuotaOverride) => api.POST("/v1/projects/{id}/sessions", { params: { path: { id: projectId } }, headers, body: isQuotaOverride ? { ...body, isQuotaOverride } : body }));
      const { data, error } = opensTrustStep ? await sendAskingTrust(send, askTrust) : await send();
      if (error !== undefined) throw new LaunchFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }),
  });
}
