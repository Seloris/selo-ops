import { useMemo } from "react";
import { api, type ProblemDetails } from "../../../api/client.ts";
import type { Dictation } from "../../../shared/lib/dictation.ts";
import { useCliLaunchQuery } from "../../settings/data/useCliLaunchQuery.ts";

// app FR-19: the recording as the raw body, with the recorder's type; a failure rejects with the problem's code.
async function transcribe(audio: Blob): Promise<string> {
  const { data, error } = await api.POST("/v1/transcribe", {
    body: audio as unknown as string,
    bodySerializer: (body) => body,
    headers: { "Content-Type": audio.type },
  });
  if (error !== undefined) throw new Error((error as Partial<ProblemDetails> | undefined)?.code ?? "");
  return data.text;
}

// app FR-19, FR-20: what the shared text field dictates with; whether a key is saved comes from the settings the
// sessions page already reads (`settings` BR-07), read again on focus and after a save.
export function useTranscribe(): Dictation {
  const hasKey = useCliLaunchQuery().data?.seloOps.hasOpenaiKey === true;
  return useMemo(() => ({ hasKey, transcribe }), [hasKey]);
}
