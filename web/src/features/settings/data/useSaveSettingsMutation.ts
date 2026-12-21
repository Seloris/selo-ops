import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { lifeKeys } from "../../life/data/useLife.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { settingsKeys } from "./settingsKeys.ts";

// `settings` BR-03: only the changed keys; the window closes on success, so the next opening reads the file again.
export function useSaveSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (changes: components["schemas"]["SeloSettingChanges"]) => {
      const { data, error } = await api.PATCH("/v1/settings", { body: changes });
      // The problem kept as the cause: the window reads its field errors (app FR-21).
      if (error !== undefined) throw new Error(problemMessage(error), { cause: error });
      return data;
    },
    onSuccess: async (_data, changes) => {
      queryClient.removeQueries({ queryKey: settingsKeys.all });
      await queryClient.invalidateQueries({ queryKey: settingsKeys.cliLaunch });
      // What a project's « Hérité » stands for (`settings` BR-08).
      await queryClient.invalidateQueries({ queryKey: settingsKeys.projects });
      // What « Archivées récentes » keeps in the sessions' list (`settings` BR-18).
      await queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
      // Whether « Seuil de quota » holds the starts now (`settings` BR-19, app FR-37).
      await queryClient.invalidateQueries({ queryKey: sessionsKeys.usage() });
      // LifeOS's vault and its notes, once « Coffre » moved (`settings` BR-37).
      if (changes.seloOps?.vault !== undefined) await queryClient.invalidateQueries({ queryKey: lifeKeys.all });
    },
  });
}
