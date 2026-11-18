import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { settingsKeys } from "./settingsKeys.ts";

export type ProjectSettings = components["schemas"]["ProjectSeloSettings"];

// projects FR-26, sessions-live FR-45: a project's own selo settings (`settings` BR-08), null while none is wanted.
export function useProjectSettingsQuery(projectId: string | null) {
  return useQuery({
    queryKey: settingsKeys.project(projectId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/settings", { params: { path: { id: projectId ?? "" } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: projectId !== null,
  });
}

// sessions-live FR-45: the « Nouvelle session » window's preset, the effective SELO_QUESTIONS of the project it shows,
// read while it is open; tagged with that project, so that a window never takes another project's.
export function useShownProjectQuestions(isOpen: boolean) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const query = useProjectSettingsQuery(isOpen ? projectId : null);
  const projectQuestions = projectId !== null && query.data !== undefined ? { projectId, questions: query.data.effective.questions } : undefined;
  return { projectQuestions, onProjectShown: setProjectId };
}
