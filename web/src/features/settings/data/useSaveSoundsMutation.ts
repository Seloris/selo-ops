import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { SoundSettings } from "../../../shared/lib/sounds.ts";
import type { SeloSettings } from "../ui/settingsForm.ts";
import { settingsKeys } from "./settingsKeys.ts";

const SOUNDS_KEY = ["sounds"] as const;

// app FR-05: « Ne pas déranger » and « Volume » from the bell, saved at once (`settings` BR-17), shown and obeyed by the
// sounds before the save answers.
export function useSaveSoundsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: SOUNDS_KEY,
    // In order, one at a time: each carries the whole sounds.
    scope: { id: "sounds" },
    mutationFn: async (sounds: SoundSettings) => {
      const { error } = await api.PATCH("/v1/settings", { body: { seloOps: { sounds } } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onMutate: async (sounds) => {
      await queryClient.cancelQueries({ queryKey: settingsKeys.cliLaunch });
      queryClient.setQueryData<SeloSettings>(settingsKeys.cliLaunch, (data) => data && { ...data, seloOps: { ...data.seloOps, sounds } });
    },
    // Read again once the last change is saved (or refused): a read made meanwhile would bring back an older value.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: SOUNDS_KEY }) === 1) return queryClient.invalidateQueries({ queryKey: settingsKeys.cliLaunch });
    },
  });
}
