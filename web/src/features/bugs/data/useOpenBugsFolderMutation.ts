import { useMutation } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { BugsFailure } from "./useBugsQuery.ts";

// bugs FR-08: the bug list's folder opened in the file explorer of the machine the API runs on.
export function useOpenBugsFolderMutation() {
  return useMutation({
    mutationFn: async () => {
      const { error } = await api.POST("/v1/bugs/open-folder");
      if (error !== undefined) throw new BugsFailure(error.code ?? null, error.detail ?? null, problemMessage(error));
    },
  });
}
