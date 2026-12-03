import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";

type Problem = components["schemas"]["ProblemDetails"];
export type ServerLog = components["schemas"]["ServerLog"];
export type ProjectServerSettings = components["schemas"]["ProjectServerSettings"];
export type SeenService = components["schemas"]["SeenService"];
export type ServerAction = "start" | "stop" | "restart" | "take-over";
export type ActionInput = { projectId: string; action: ServerAction; checkout: string | null; names: string[]; isConfirmed?: boolean; pids?: number[] };

export const serversKeys = {
  all: ["servers"] as const,
  list: () => [...serversKeys.all, "list"] as const,
  log: (projectId: string, checkout: string | null, name: string) => [...serversKeys.all, "log", projectId, checkout, name] as const,
  settings: (projectId: string) => [...serversKeys.all, "settings", projectId] as const,
};

// A refused action with the problem's code and, for port_held, the program on the port (`servers` FR-06, FR-09).
export class ServerActionError extends Error {
  readonly code: string | null;
  readonly held: Problem["held"] | null;
  constructor(problem: unknown) {
    super(problemMessage(problem));
    const p = (typeof problem === "object" && problem !== null ? problem : {}) as Partial<Problem>;
    this.code = p.code ?? null;
    this.held = p.held ?? null;
  }
}

// `servers` FR-01: read every 5 s on the page; the shell's tab count (`app` FR-03) reads the same answer every 30 s, since a
// read probes the machine's ports.
export function useServersQuery(refetchInterval = 5_000) {
  return useQuery({
    queryKey: serversKeys.list(),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/servers");
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    placeholderData: keepPreviousData,
    refetchInterval,
  });
}

export function useServerActionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, action, checkout, names, isConfirmed, pids }: ActionInput) => {
      const options = { params: { path: { id: projectId } }, body: { checkout, names, ...(isConfirmed === undefined ? {} : { isConfirmed }), ...(pids === undefined ? {} : { pids }) } };
      const { error, response } =
        action === "start"
          ? await api.POST("/v1/servers/{id}/start", options)
          : action === "stop"
            ? await api.POST("/v1/servers/{id}/stop", options)
            : action === "restart"
              ? await api.POST("/v1/servers/{id}/restart", options)
              : await api.POST("/v1/servers/{id}/take-over", options);
      if (!response.ok) throw new ServerActionError(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: serversKeys.list() }),
  });
}

// `servers` FR-11: read every 2 s while the panel is open.
export function useServerLogQuery(target: { projectId: string; checkout: string | null; name: string } | null) {
  return useQuery({
    queryKey: target === null ? [...serversKeys.all, "log", "none"] : serversKeys.log(target.projectId, target.checkout, target.name),
    queryFn: async () => {
      if (target === null) throw new Error("no server");
      const { data, error } = await api.GET("/v1/servers/{id}/log", {
        params: { path: { id: target.projectId }, query: { name: target.name, ...(target.checkout === null ? {} : { checkout: target.checkout }) } },
      });
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: target !== null,
    refetchInterval: 2_000,
  });
}

// `servers` FR-04: « Garder lancé » and « Relancer sur changement ».
export function useSaveServerSettingsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, ...body }: { projectId: string; checkout: string | null; name: string; isKeepAlive?: boolean; isRestartOnChange?: boolean }) => {
      const { error, response } = await api.PUT("/v1/servers/{id}/server-settings", { params: { path: { id: projectId } }, body });
      if (!response.ok) throw new Error(problemMessage(error));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: serversKeys.list() }),
  });
}

// `servers` FR-12: a project's « Réglages ».
export function useProjectServerSettingsQuery(projectId: string | null) {
  return useQuery({
    queryKey: serversKeys.settings(projectId ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/servers/{id}/settings", { params: { path: { id: projectId ?? "" } } });
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: projectId !== null,
  });
}

export function useSaveProjectServerSettingsMutation(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { isFixedPortsForced?: boolean; seenServices?: SeenService[]; reloads?: { name: string; value: boolean | null } }) => {
      const { data, error } = await api.PUT("/v1/servers/{id}/settings", { params: { path: { id: projectId } }, body });
      if (data === undefined) throw new Error(problemMessage(error));
      return data;
    },
    onSuccess: (data) => queryClient.setQueryData(serversKeys.settings(projectId), data),
    onSettled: () => queryClient.invalidateQueries({ queryKey: serversKeys.list() }),
  });
}
