import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { projectsKeys } from "../../projects/data/projectsKeys.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { sendAskingQuota } from "../../sessions/ui/usageQuotas.ts";

export const workbenchKeys = {
  all: ["workbench"] as const,
  landings: (projectId: string) => [...workbenchKeys.all, "landings", projectId] as const,
  ideas: (projectId: string) => [...workbenchKeys.all, "ideas", projectId] as const,
  todos: (projectId: string) => [...workbenchKeys.all, "todos", projectId] as const,
  qaRuns: (projectId: string) => [...workbenchKeys.all, "qa", projectId] as const,
  qaRun: (projectId: string, runId: string) => [...workbenchKeys.qaRuns(projectId), runId] as const,
  landed: (projectId: string) => [...workbenchKeys.all, "landed", projectId] as const,
  landedPr: (projectId: string, sha: string) => [...workbenchKeys.all, "landedPr", projectId, sha] as const,
  entryFiles: (projectId: string, worktree: string, sha: string) => [...workbenchKeys.all, "entryFiles", projectId, worktree, sha] as const,
  baseBranch: (projectId: string) => [...workbenchKeys.all, "baseBranch", projectId] as const,
  cleanup: (projectId: string) => [...workbenchKeys.all, "cleanup", projectId] as const,
  push: (projectId: string) => [...workbenchKeys.all, "push", projectId] as const,
  pushPreview: (projectId: string) => [...workbenchKeys.all, "pushPreview", projectId] as const,
};

// `workbench` FR-10: a failed call keeps the problem's code, which the page words; the message is never shown.
export type UncommittedFile = NonNullable<components["schemas"]["ProblemDetails"]["files"]>[number];
export class WorkbenchFailure extends Error {
  readonly code: string | null;
  // FR-80: the files not committed a test is refused for.
  readonly files: UncommittedFile[];
  // FR-88: the last lines the remote, the pre-push hook or git said of a refused push.
  readonly output: string[];

  constructor(code: string | null, message: string, files: UncommittedFile[] = [], output: string[] = []) {
    super(message);
    this.code = code;
    this.files = files;
    this.output = output;
    this.name = "WorkbenchFailure";
  }
}

export const failureOf = (error: { code?: string; files?: UncommittedFile[]; pushOutput?: string[] }) => new WorkbenchFailure(error.code ?? null, problemMessage(error), error.files, error.pushOutput);

// `workbench` FR-02: the entries read again every 5 s; a failed refresh keeps the last ones read. None read while no
// project is known (`sessions-live` FR-116).
export function useLandingsQuery(projectId: string | null) {
  return useQuery({
    queryKey: workbenchKeys.landings(projectId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/landings", { params: { path: { id: projectId ?? "" } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: projectId !== null,
    refetchInterval: 5_000,
  });
}

// `workbench` FR-26: the landed PRs, 30 a page. Git runs behind it (`session` BR-01), so never on the 5 s refresh: read on
// opening « PR », again when the changelog's text changes (`changelog`, while the journal reads it) and once a minute.
export function useLandedPrsQuery(projectId: string, isEnabled: boolean, changelog: string | null | undefined) {
  const queryClient = useQueryClient();
  // The text last seen for this project: its first value is the one the list was read with; a folded journal reads none.
  const seen = useRef<{ projectId: string; changelog: string | null } | null>(null);
  useEffect(() => {
    if (changelog === undefined) return;
    const last = seen.current;
    seen.current = { projectId, changelog };
    if (last?.projectId === projectId && last.changelog !== changelog) void queryClient.invalidateQueries({ queryKey: workbenchKeys.landed(projectId) });
  }, [projectId, changelog, queryClient]);
  return useInfiniteQuery({
    queryKey: workbenchKeys.landed(projectId),
    queryFn: async ({ pageParam }) => {
      const { data, error } = await api.GET("/v1/projects/{id}/landed", { params: { path: { id: projectId }, query: { skip: String(pageParam) } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextSkip ?? undefined,
    enabled: isEnabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
}

// `workbench` FR-27: one landed PR and its files with their diff, read once (a commit does not change).
export function useLandedPrQuery(projectId: string, sha: string | null) {
  return useQuery({
    queryKey: workbenchKeys.landedPr(projectId, sha ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/landed/{sha}", { params: { path: { id: projectId, sha: sha ?? "" } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: sha !== null,
    staleTime: Infinity,
  });
}

// `workbench` FR-03: the files an entry's branch changes against its merge base, read once per commit of the entry.
export function useEntryFilesQuery(projectId: string, entry: { worktree: string; sha: string } | null) {
  return useQuery({
    queryKey: workbenchKeys.entryFiles(projectId, entry?.worktree ?? "", entry?.sha ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/landings/{worktree}/files", path(projectId, entry?.worktree ?? ""));
      if (error !== undefined) throw failureOf(error);
      return data.files;
    },
    enabled: entry !== null,
    staleTime: Infinity,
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

// `dev-agent` BR-10, `workbench` FR-16, `bug-monitor` BR-17: a work handed to the project's dev agent; none while no project is known.
// `projectId` beside the work: handed on to another project's dev agent (`dev-agent` BR-14), a bug's fix of another project.
export function useHandOffMutation(projectId: string | null) {
  return useMutation({
    mutationFn: async ({ projectId: target, ...work }: components["schemas"]["DevAgentWork"] & { projectId?: string }) => {
      const { error } = await api.POST("/v1/projects/{id}/dev-agent/work", { params: { path: { id: target ?? projectId ?? "" } }, body: work });
      if (error !== undefined) throw failureOf(error);
    },
  });
}

const path = (projectId: string, worktree: string) => ({ params: { path: { id: projectId, worktree } } });

// `workbench` FR-35: the release train of several entries started (`session` BR-56), the list read again so that they read
// launched at once.
// `session` BR-68: held by the quota, it asks the person first, and goes on their yes.
export function useLaunchTrainMutation(projectId: string) {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  return useMutation({
    mutationFn: async (worktrees: string[]) => {
      const { error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/projects/{id}/landings/train", { params: { path: { id: projectId } }, body: isQuotaOverride ? { worktrees, isQuotaOverride } : { worktrees } }), askQuota);
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: workbenchKeys.landings(projectId) }),
  });
}

// `workbench` FR-11: the landing session started, the list read again so that the entry reads launched at once.
// `session` BR-68: held by the quota, it asks the person first, and goes on their yes.
export function useLaunchLandingMutation(projectId: string) {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  return useMutation({
    mutationFn: async (worktree: string) => {
      const { error } = await sendAskingQuota((isQuotaOverride) => api.POST("/v1/projects/{id}/landings/{worktree}/launch", { ...path(projectId, worktree), ...(isQuotaOverride ? { body: { isQuotaOverride } } : {}) }), askQuota);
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

// `projects` FR-39: the base branch and the local branches, read while « Réglages du projet » is open (git runs behind it,
// `session` BR-01: never on the 5 s refresh).
export function useBaseBranchQuery(projectId: string, isOpen: boolean) {
  return useQuery({
    queryKey: workbenchKeys.baseBranch(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/base-branch", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: isOpen,
  });
}

// `projects` FR-39, `project` BR-15: the manifest written, then every reader of the base branch read again.
export function useSaveBaseBranchMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (branch: string) => {
      const { data, error } = await api.PUT("/v1/projects/{id}/base-branch", { params: { path: { id: projectId } }, body: { branch } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(workbenchKeys.baseBranch(projectId), data);
      await Promise.all([queryClient.invalidateQueries({ queryKey: projectsKeys.list() }), queryClient.invalidateQueries({ queryKey: workbenchKeys.landed(projectId) }), queryClient.invalidateQueries({ queryKey: [...workbenchKeys.all, "entryFiles", projectId] })]);
    },
  });
}

// `workbench` FR-59: the worktrees whose work landed, read while « Nettoyer les worktrees » is open (git and a walk of
// each folder run behind it: never on the 5 s refresh), read anew at each opening.
export function useCleanupQuery(projectId: string, isOpen: boolean) {
  return useQuery({
    queryKey: workbenchKeys.cleanup(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/worktrees/cleanup", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: isOpen,
    gcTime: 0,
  });
}

// `workbench` FR-59: the worktrees shown removed with their branches; the projects (worktrees, slots) read again.
export function useCleanupMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (worktrees: string[]) => {
      const { data, error } = await api.POST("/v1/projects/{id}/worktrees/cleanup", { params: { path: { id: projectId } }, body: { worktrees } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: workbenchKeys.cleanup(projectId) }), queryClient.invalidateQueries({ queryKey: projectsKeys.list() })]),
  });
}

// `workbench` FR-86: the base branch's commits to push, the remote not asked; git runs behind it (`session` BR-01), so every
// 30 s and on focus, never on the 5 s refresh.
export function usePushStateQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.push(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/push", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    refetchInterval: 30_000,
  });
}

// `workbench` FR-87: the remote asked once per opening; the list a person reads never changes by itself.
export function usePushPreviewQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.pushPreview(projectId),
    queryFn: async () => {
      const { data, error, response } = await api.GET("/v1/projects/{id}/push/preview", { params: { path: { id: projectId } } });
      if (!response.ok || error !== undefined) throw failureOf(error ?? {});
      return data;
    },
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

// `workbench` FR-88: the commit shown pushed; the button and the projects' « commits non poussés » read again whatever the
// outcome. An answer with no body (the API gone behind the proxy) is a failure, never a push done.
export function usePushMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (shown: components["schemas"]["PushRequest"]) => {
      const { data, error, response } = await api.POST("/v1/projects/{id}/push", { params: { path: { id: projectId } }, body: shown });
      if (!response.ok || error !== undefined) throw failureOf(error ?? {});
      return data;
    },
    onMutate: () => {
      queryClient.setQueryData<components["schemas"]["PushState"]>(workbenchKeys.push(projectId), (state) => state && { ...state, isRunning: true });
    },
    // FR-87: the list shown is no longer true: a new one is asked, the old one gone meanwhile.
    onError: (error) => {
      if (error instanceof WorkbenchFailure && error.code === "push_changed") void queryClient.resetQueries({ queryKey: workbenchKeys.pushPreview(projectId) });
    },
    onSettled: () => Promise.all([queryClient.invalidateQueries({ queryKey: workbenchKeys.push(projectId) }), queryClient.invalidateQueries({ queryKey: projectsKeys.list() })]),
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

// `workbench` FR-29: the project's recettes, read again every 5 s.
export function useQaRunsQuery(projectId: string) {
  return useQuery({
    queryKey: workbenchKeys.qaRuns(projectId),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/qa-runs", { params: { path: { id: projectId } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    refetchInterval: 5_000,
  });
}

// `workbench` FR-31: one recette with its report, read again with the list; none while no recette is picked.
export function useQaRunQuery(projectId: string, runId: string | null) {
  return useQuery({
    queryKey: workbenchKeys.qaRun(projectId, runId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/{id}/qa-runs/{runId}", { params: { path: { id: projectId, runId: runId ?? "" } } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
    enabled: runId !== null,
    refetchInterval: 5_000,
  });
}

// `workbench` FR-30, FR-39, `sessions-live` FR-136, `qa` BR-01, BR-07: a recette started, of the project
// named at each call (the window's « Dans » free to change it), the list read again so that it shows at once.
export function useLaunchQaMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, body }: { projectId: string; body: components["schemas"]["LaunchQa"] }) => {
      const { error } = await api.POST("/v1/projects/{id}/qa-runs", { params: { path: { id: projectId } }, body });
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: (_data, _error, { projectId }) => queryClient.invalidateQueries({ queryKey: workbenchKeys.qaRuns(projectId) }),
  });
}

// `workbench` FR-32: a « KO » check handed to the project's dev agent, the recette read again so that it reads handed.
export function useHandOffQaCheckMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    // `dev-agent` BR-12: `launch`, the person's choices, none for the defaults.
    mutationFn: async ({ runId, index, launch }: { runId: string; index: number; launch?: components["schemas"]["DevLaunch"] | undefined }) => {
      const { error } = await api.POST("/v1/projects/{id}/qa-runs/{runId}/checks/{index}/hand-off", { params: { path: { id: projectId, runId, index } }, ...(launch === undefined ? {} : { body: { launch } }) });
      if (error !== undefined) throw failureOf(error);
    },
    onSettled: (_data, _error, { runId }) => queryClient.invalidateQueries({ queryKey: workbenchKeys.qaRun(projectId, runId) }),
  });
}

// `workbench` FR-38, `sessions-live` FR-135, `researcher` BR-06: a research on a project, from the launcher's window; the
// project's questions and the agents read again.
export function useStartResearchMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, text }: { projectId: string; text: string }) => {
      const { data, error } = await api.POST("/v1/projects/{id}/research", { params: { path: { id: projectId } }, body: { text } });
      if (error !== undefined) throw failureOf(error);
      // A research Claude Code did not start comes back recorded as failed: a refusal for the window (FR-135).
      if (data.state === "failed") throw new WorkbenchFailure("agent_unnamed", data.errorDetail ?? "");
    },
    onSettled: (_data, _error, { projectId }) => {
      void queryClient.invalidateQueries({ queryKey: projectsKeys.questionsOf(projectId) });
      void queryClient.invalidateQueries({ queryKey: sessionsKeys.list() });
    },
  });
}
