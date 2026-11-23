import { useQuery } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { sessionsKeys } from "./sessionsKeys.ts";

// sessions-live FR-146: whether claude.ai lets the artifact show in a frame, read once per artifact while its window is open.
export function useArtifactEmbedQuery(url: string) {
  return useQuery({
    queryKey: sessionsKeys.artifactEmbed(url),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/artifacts/embed", { params: { query: { url } } });
      if (error !== undefined) throw new Error("artifact check failed");
      return data.isEmbeddable;
    },
    staleTime: Infinity,
    retry: false,
  });
}
