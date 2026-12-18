import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";

type Problem = components["schemas"]["ProblemDetails"];
export type AppTarget = { projectId: string; component: string };
export type AppSettingsChange = { isShown?: boolean; name?: string; description?: string };

export const appsKeys = {
  all: ["apps"] as const,
  list: () => [...appsKeys.all, "list"] as const,
};

// A refused start or stop with the problem's code and, for port_held, the program on the port; for fixed_ports_held, the checkout holding them (`apps` FR-03, FR-04).
export class AppActionError extends Error {
  readonly code: string | null;
  readonly held: Problem["held"] | null;
  readonly heldBy: Problem["heldBy"] | null;
  constructor(problem: unknown) {
    super(problemMessage(problem));
    const p = (typeof problem === "object" && problem !== null ? problem : {}) as Partial<Problem>;
    this.code = p.code ?? null;
    this.held = p.held ?? null;
    this.heldBy = p.heldBy ?? null;
  }
}

// `apps` FR-01: read every 5 s.
export function useAppsQuery() {
  return useQuery({
    queryKey: appsKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/apps");
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    placeholderData: keepPreviousData,
    refetchInterval: 5_000,
  });
}

// `apps` FR-07: whether the app lets Selo Ops show it, read once per opening; a failed read shows the frame.
export function useAppFrameQuery({ projectId, component }: AppTarget) {
  return useQuery({
    queryKey: [...appsKeys.all, "frame", projectId, component] as const,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/apps/{project}/{component}/frame", { params: { path: { project: projectId, component } } });
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    // Never read again while the view stays open (a focus, a reconnect); dropped once it closes.
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

// `apps` FR-03: « Démarrer » and « Arrêter » on the app's base checkout.
export function useAppActionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, component, action, isConfirmed }: AppTarget & { action: "start" | "stop"; isConfirmed?: boolean }) => {
      const path = { params: { path: { project: projectId, component } } };
      const { error, response } =
        action === "start"
          ? await api.POST("/v1/apps/{project}/{component}/start", path)
          : await api.POST("/v1/apps/{project}/{component}/stop", { ...path, body: isConfirmed === undefined ? {} : { isConfirmed } });
      if (!response.ok) throw new AppActionError(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: appsKeys.list() }),
  });
}

// `apps` FR-05: « Afficher », the name and the description, each kept at once.
export function useSaveAppSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, component, ...body }: AppTarget & AppSettingsChange) => {
      const { data, error, response } = await api.PUT("/v1/apps/{project}/{component}/settings", { params: { path: { project: projectId, component } }, body });
      if (!response.ok || data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    // The stored app at once, so a field left shows what was kept before the next read.
    onSuccess: (saved) =>
      queryClient.setQueryData<components["schemas"]["AppsResponse"]>(appsKeys.list(), (current) =>
        current === undefined ? current : { apps: current.apps.map((a) => (a.projectId === saved.projectId && a.component === saved.component ? saved : a)) },
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: appsKeys.list() }),
  });
}
