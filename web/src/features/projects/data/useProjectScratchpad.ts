import { useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { createScratchpadSaver, type ScratchpadSaver } from "../../../shared/lib/scratchpadSaver.ts";
import { projectsKeys } from "./projectsKeys.ts";

// sessions-live FR-234, `project` BR-42: read each time the window opens, never polled: the field then holds the text.
export function useProjectScratchpadQuery(projectId: string, isEnabled: boolean) {
  return useQuery({
    queryKey: projectsKeys.scratchpad(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/scratchpad", { params: { path: { id: projectId } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: isEnabled,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

// The last saver that sent each project's text: it outlives the window, so that a text still on its way or refused as the
// window closed shows when it opens again.
const savers = new Map<string, ScratchpadSaver>();

export function unsavedScratchpadOf(projectId: string): ScratchpadSaver | null {
  const saver = savers.get(projectId);
  return saver === undefined || saver.isSaved() ? null : saver;
}

export function createProjectScratchpadSaver(projectId: string, saved: string): ScratchpadSaver {
  const saver = createScratchpadSaver(saved, async (text, isLeaving) => {
    savers.set(projectId, saver);
    const { error, response } = await api.PUT("/v1/projects/{id}/scratchpad", { params: { path: { id: projectId } }, body: { text }, keepalive: isLeaving });
    // A refusal with an empty body gives no `error`.
    if (!response.ok) throw new Error(problemMessage(error));
  });
  return saver;
}
