import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { worktreeDefaultOf } from "../ui/settingsForm.ts";
import { settingsKeys } from "./settingsKeys.ts";
import { useCliLaunchQuery } from "./useCliLaunchQuery.ts";

export type ProjectSettings = components["schemas"]["ProjectSeloSettings"];

// sessions-live FR-200, FR-201: read once per project, never polled nor read again on focus (the call runs a git
// check); its save puts the answer in the cache.
const projectSettingsQuery = (projectId: string) => ({
  queryKey: settingsKeys.project(projectId),
  queryFn: async () => {
    const { data, error } = await api.GET("/v1/projects/{id}/settings", { params: { path: { id: projectId } } });
    if (error !== undefined) throw new Error(problemMessage(error));
    return data;
  },
  staleTime: Infinity,
});

// projects FR-26, sessions-live FR-45: a project's own selo settings (`settings` BR-08), null while none is wanted.
export function useProjectSettingsQuery(projectId: string | null) {
  return useQuery({ ...projectSettingsQuery(projectId ?? ""), enabled: projectId !== null });
}

// sessions-live FR-201, FR-210: the preset and the target branch (null: the base) of each project a block shows, by
// project id, once read.
export function useProjectPresets(projectIds: string[]): Map<string, { preset: ProjectSettings["preset"]; target: string | null }> {
  const queries = useQueries({ queries: projectIds.map(projectSettingsQuery) });
  return new Map(projectIds.flatMap((id, i) => (queries[i]?.data ? [[id, { preset: queries[i].data.preset, target: queries[i].data.effective.SELO_TARGET }] as const] : [])));
}

// sessions-live FR-45, FR-200: the « Nouvelle session » window's presets from the project it shows: its effective
// SELO_QUESTIONS, its preset, and « Nouveau worktree » while the project's or the user's file sets « Worktree » (null:
// FR-49's last choice), and its target branch (FR-211, null: the base); read while it is open, tagged with that project, so that a window never takes another project's.
export function useShownProjectQuestions(isOpen: boolean) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const query = useProjectSettingsQuery(isOpen ? projectId : null);
  const user = useCliLaunchQuery();
  const data = query.data;
  const projectQuestions =
    // The user's settings unreadable: the project's file alone decides.
    projectId !== null && data !== undefined && !user.isPending
      ? { projectId, questions: data.effective.SELO_QUESTIONS, preset: data.preset, worktree: worktreeDefaultOf(data.values.SELO_WORKTREE, user.data?.values.SELO_WORKTREE), target: data.effective.SELO_TARGET }
      : undefined;
  return { projectQuestions, onProjectShown: setProjectId };
}
