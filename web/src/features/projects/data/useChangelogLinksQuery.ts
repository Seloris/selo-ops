import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../../api/client.ts";
import { projectsKeys } from "./projectsKeys.ts";

// projects FR-18: each changelog entry's landing commit and developing session. Git runs behind it, so never on the page's 5 s
// refresh: read again when the file's text changes, and once a minute for a line committed or a session found since; the
// links last read stay while the next read runs. A failed read gives no link, never an error.
export function useChangelogLinksQuery(projectId: string | null, text: string | null | undefined) {
  return useQuery({
    queryKey: projectsKeys.changelogLinks(projectId ?? "", text ?? ""),
    queryFn: async () => {
      const { data } = await api.GET("/v1/projects/{id}/changelog/links", { params: { path: { id: projectId ?? "" } } });
      return data?.links ?? [];
    },
    enabled: projectId !== null && typeof text === "string",
    placeholderData: keepPreviousData,
    staleTime: Infinity,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
