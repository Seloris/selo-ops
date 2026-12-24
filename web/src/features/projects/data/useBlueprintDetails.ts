import { useQueries } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { blueprintReadOf, type BlueprintRead } from "./projectView.ts";
import { projectsKeys } from "./projectsKeys.ts";
import { REFRESH_MS } from "./useProjectsQuery.ts";

// projects FR-11, FR-12, sessions-live FR-218: the delta and the decisions the projects list leaves out, by blueprint name,
// read while something shows them and as often as the list.
export function useBlueprintDetails(projectId: string | null, names: string[]): Map<string, BlueprintRead> {
  const shown = projectId === null ? [] : names;
  const queries = useQueries({
    queries: shown.map((name) => ({
      queryKey: projectsKeys.blueprint(projectId ?? "", name),
      queryFn: async () => {
        const { data, error } = await api.GET("/v1/projects/{id}/blueprints/{name}", { params: { path: { id: projectId ?? "", name } } });
        if (error !== undefined) throw new Error(problemMessage(error));
        return data;
      },
      refetchInterval: REFRESH_MS,
      retry: false,
    })),
  });
  return new Map(queries.map((query, i) => [shown[i] ?? "", blueprintReadOf(query)]));
}
