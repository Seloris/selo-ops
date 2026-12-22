import { useQuery } from "@tanstack/react-query";
import type { components } from "../../../api/schema.d.ts";
import { api, problemMessage } from "../../../api/client.ts";
import { settingsKeys } from "./settingsKeys.ts";

export type PluginVersions = components["schemas"]["PluginVersions"];
export type PluginVersion = components["schemas"]["PluginVersion"];

// app FR-44, projects FR-40, sessions-live FR-39: the selo plugins' developed and installed versions (`project` BR-38),
// read again every minute: a release in the developed checkout or an update of Claude Code's plugins shows without a reload.
export function usePluginVersionsQuery() {
  return useQuery({
    queryKey: settingsKeys.pluginVersions,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/plugin-versions");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
}

// projects FR-41: a project's update session while it is open (`project` BR-44).
export const updateSessionOf = (data: PluginVersions | undefined, projectId: string): string | null =>
  data?.plugins.flatMap((p) => p.projects?.behind ?? []).find((p) => p.id === projectId)?.updateSessionId ?? null;

// The developed version of a plugin, by name; null when unknown or not read yet.
export const developedOf = (data: PluginVersions | undefined, name: string): string | null => data?.plugins.find((p) => p.name === name)?.developed ?? null;
