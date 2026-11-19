import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { projectsKeys } from "../../projects/data/projectsKeys.ts";

export const workbenchKeys = {
  all: ["workbench"] as const,
  landings: (projectId: string) => [...workbenchKeys.all, "landings", projectId] as const,
  ideas: (projectId: string) => [...workbenchKeys.all, "ideas", projectId] as const,
  todos: (projectId: string) => [...workbenchKeys.all, "todos", projectId] as const,
};

// `workbench` FR-10: a failed call keeps the problem's code, which the page words; the message is never shown.
export class WorkbenchFailure extends Error {
  readonly code: string | null;

  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "WorkbenchFailure";
  }
}

const failureOf = (error: { code?: string }) => new WorkbenchFailure(error.code ?? null, problemMessage(error));

// `workbench` FR-02: the entries read again every 5 s; a failed refresh keeps the last ones read.
export function useLandingsQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.landings(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/landings", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    refetchInterval: 5_000,
  });
}

// `workbench` FR-08: the ideas, read again with the same refresh.
export function useIdeasQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.ideas(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/ideas", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    refetchInterval: 5_000,
  });
}

// `dev-agent` BR-10, `workbench` FR-16, `bugs` FR-05: a work handed to the project's dev agent; none while no project is known.
export function useHandOffMutation(projectId: string | null) {
  return useMutation({
    mutationFn: async (work: components["schemas"]["DevAgentWork"]) => {
      const { error } = await api.POST("/v1/projects/{id}/dev-agent/work", { params: { path: { id: projectId ?? "" } }, body: work });
      if (error !== undefined) throw failureOf(error);
    },
  });
}

const path = (projectId: string, worktree: string) => ({ params: { path: { id: projectId, worktree } } });

// `workbench` FR-04: the person's yes sent to the dev agent, the list read again so that the entry reads asked at once.
export function useLandMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (worktree: string) => {
      const { error } = await api.POST("/v1/projects/{id}/landings/{worktree}/land", path(projectId, worktree));
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.landings(projectId) }),
  });
}

// `workbench` FR-11: the landing session started, the list read again so that the entry reads launched at once.
export function useLaunchLandingMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (worktree: string) => {
      const { error } = await api.POST("/v1/projects/{id}/landings/{worktree}/launch", path(projectId, worktree));
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.landings(projectId) }),
  });
}

// `workbench` FR-07: the entry's file deleted, the list read again, and the projects' counts (tiles, « Dashboard Projet » badge).
export function useRemoveLandingMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (worktree: string) => {
      const { error } = await api.DELETE("/v1/projects/{id}/landings/{worktree}", path(projectId, worktree));
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: workbenchKeys.landings(projectId) }), queryClient.invalidateQueries({ queryKey: projectsKeys.list() })]),
  });
}

// `workbench` FR-06: the entry's worktree folder opened on the machine Selo Ops runs on.
export function useOpenWorktreeMutation(projectId: string) {
  return useMutation({
    mutationFn: async (worktree: string) => {
      const { error } = await api.POST("/v1/projects/{id}/landings/{worktree}/open-folder", path(projectId, worktree));
      if (error !== undefined) throw failureOf(error);
    },
  });
}

// `workbench` FR-19: the to-do items, read again every 5 s (an estimate landing meanwhile, `todo` BR-02).
export function useTodosQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.todos(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/todos", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    refetchInterval: 5_000,
  });
}

const itemPath = (projectId: string, itemId: string) => ({ params: { path: { id: projectId, itemId } } });

// `workbench` FR-20: an item added at the end of the list.
export function useAddTodoMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: components["schemas"]["TodoInput"]) => {
      const { data, error } = await api.POST("/v1/projects/{id}/todos", { params: { path: { id: projectId } }, body });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.todos(projectId) }),
  });
}

// `workbench` FR-21: an item's title, description or chosen size.
export function useUpdateTodoMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ itemId, patch }: { itemId: string; patch: components["schemas"]["TodoPatch"] }) => {
      const { data, error } = await api.PATCH("/v1/projects/{id}/todos/{itemId}", { ...itemPath(projectId, itemId), body: patch });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.todos(projectId) }),
  });
}

// `workbench` FR-21: an item deleted.
export function useRemoveTodoMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await api.DELETE("/v1/projects/{id}/todos/{itemId}", itemPath(projectId, itemId));
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.todos(projectId) }),
  });
}

// `workbench` FR-22, `todo` BR-04: an item handed to the project's dev agent, its launch date then read.
export function useLaunchTodoMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) => {
      const { error } = await api.POST("/v1/projects/{id}/todos/{itemId}/launch", itemPath(projectId, itemId));
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.todos(projectId) }),
  });
}

// `workbench` FR-23, `todo` BR-05: an idea turned into an item; both lists read again, and the projects' idea counts.
export function useConvertIdeaMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (idea: components["schemas"]["IdeaToConvert"]) => {
      const { data, error } = await api.POST("/v1/projects/{id}/ideas/convert", { params: { path: { id: projectId } }, body: idea });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: workbenchKeys.todos(projectId) }),
        queryClient.invalidateQueries({ queryKey: workbenchKeys.ideas(projectId) }),
        queryClient.invalidateQueries({ queryKey: projectsKeys.list() }),
      ]),
  });
}

// `project` BR-09: an idea appended from the multi-action input; the ideas read again, and the projects' idea counts.
export function useAddIdeaMutation(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (text: string) => {
      const { data, error } = await api.POST("/v1/projects/{id}/ideas", { params: { path: { id: projectId ?? "" } }, body: { text } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: workbenchKeys.ideas(projectId ?? "") }), queryClient.invalidateQueries({ queryKey: projectsKeys.list() })]),
  });
}
