import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { projectsKeys } from "../../projects/data/projectsKeys.ts";

export const workbenchKeys = {
  all: ["workbench"] as const,
  landings: (projectId: string) => [...workbenchKeys.all, "landings", projectId] as const,
  ideas: (projectId: string) => [...workbenchKeys.all, "ideas", projectId] as const,
  queue: (projectId: string) => [...workbenchKeys.all, "queue", projectId] as const,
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

// `workbench` FR-13, `bugs` FR-10: a project's task queue read again every 5 s; none while no project is known.
export function useQueueQuery(projectId: string | null) {
  return useQuery({
    queryKey: workbenchKeys.queue(projectId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/queue", { params: { path: { id: projectId ?? "" } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: projectId !== null,
    refetchInterval: 5_000,
  });
}

type AddTask = components["schemas"]["AddQueueTask"];
type TaskAction = { kind: "move"; task: string; direction: "up" | "down" } | { kind: "requeue"; task: string } | { kind: "remove"; task: string } | { kind: "clearLanded" } | { kind: "parallelism"; parallelism: number } | { kind: "add"; task: AddTask };

// `workbench` FR-13 to FR-16, `bugs` FR-10: every change of the file, the queue read again after it.
export function useQueueMutation(projectId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (action: TaskAction) => {
      const id = projectId ?? "";
      const task = (taskId: string) => ({ params: { path: { id, task: taskId } } });
      const project = { params: { path: { id } } };
      const { error } =
        action.kind === "add"
          ? await api.POST("/v1/projects/{id}/queue/tasks", { ...project, body: action.task })
          : action.kind === "parallelism"
            ? await api.PUT("/v1/projects/{id}/queue/parallelism", { ...project, body: { parallelism: action.parallelism } })
            : action.kind === "move"
              ? await api.POST("/v1/projects/{id}/queue/tasks/{task}/move", { ...task(action.task), body: { direction: action.direction } })
              : action.kind === "requeue"
                ? await api.POST("/v1/projects/{id}/queue/tasks/{task}/requeue", task(action.task))
                : action.kind === "remove"
                  ? await api.DELETE("/v1/projects/{id}/queue/tasks/{task}", task(action.task))
                  : await api.DELETE("/v1/projects/{id}/queue/landed", project);
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.queue(projectId ?? "") }),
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

// `workbench` FR-07: the entry's file deleted, the list read again, and the projects' counts (tiles, « Atelier » badge).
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
