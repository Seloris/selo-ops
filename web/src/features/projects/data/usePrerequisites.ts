import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import { t } from "../../../shared/lib/i18n/index.ts";
import { settingsKeys } from "../../settings/data/settingsKeys.ts";
import { useSaveSettingsMutation } from "../../settings/data/useSaveSettingsMutation.ts";
import { installFailureOf, withRefusedGit, type AddPrerequisites, type CliState, type Git, type SeloPluginName } from "../ui/prerequisites.ts";
import { projectsKeys } from "./projectsKeys.ts";

class InstallError extends Error {
  readonly code: string | null;
  constructor(code: string | null, message: string) {
    super(message);
    this.code = code;
    this.name = "InstallError";
  }
}

// projects FR-42, FR-43: what an add needs on this machine, read while « Ajouter un projet » is open, for the folder it
// checks; never polled. `onAct`: the person acted on one, so an earlier refusal of the add no longer holds.
// `refusedGit`: what that refusal says git lacks.
export function usePrerequisites({ isOpen, path, cli, refusedGit, onAct }: { isOpen: boolean; path: string | null; cli: CliState; refusedGit: Git | null; onAct(): void }): AddPrerequisites {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: projectsKeys.prerequisites(isOpen ? (path ?? "") : null),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/prerequisites", { params: { query: path === null ? {} : { path } } });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    enabled: isOpen,
    // Each opening, and each folder, is read anew; the last lines stay meanwhile.
    gcTime: 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  // The query's own focus only sees a hidden tab: a terminal beside the window, where git was just configured, is not one.
  useEffect(() => {
    if (!isOpen) return;
    // A read already under way is enough.
    const reread = () => {
      // Configured meanwhile, maybe: the next add tells.
      if (refusedGit !== null) onAct();
      for (const queryKey of [projectsKeys.allPrerequisites(), settingsKeys.cliLaunch]) void queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
    };
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, [isOpen, queryClient, refusedGit, onAct]);

  const install = useMutation({
    mutationFn: async (name: SeloPluginName) => {
      const { error } = await api.POST("/v1/prerequisites/plugins/{name}/install", { params: { path: { name } } });
      if (error !== undefined) throw new InstallError(error.code ?? null, problemMessage(error));
    },
    // A failure too: the marketplace may be known now, or another window installing. Awaited, so that « Installer »
    // never shows again on a plugin just installed.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectsKeys.allPrerequisites() }),
        queryClient.invalidateQueries({ queryKey: settingsKeys.pluginVersions }),
      ]),
  });
  const saveSettings = useSaveSettingsMutation();

  const isUnread = query.data === undefined || query.isPlaceholderData;
  return {
    data: withRefusedGit(query.data, refusedGit),
    cli,
    isReading: isUnread,
    // Kept while a failed read is tried again.
    hasFailed: query.isError || (isUnread && query.errorUpdateCount > 0),
    isFetching: query.isFetching,
    installing: install.isPending ? install.variables : (query.data?.installing ?? null),
    installFailure: install.isError ? { name: install.variables, ...installFailureOf(install.error instanceof InstallError ? install.error.code : null, install.error.message) } : null,
    isEnablingCli: saveSettings.isPending,
    enableCliError: saveSettings.isError ? t("projects.prerequisites.cliFailed", { message: saveSettings.error.message || t("projects.page.errorUnknown") }) : null,
    enableCli: () => {
      onAct();
      saveSettings.mutate({ seloOps: { cliLaunch: true } });
    },
    install: (name) => {
      onAct();
      install.mutate(name);
    },
    recheck: () => {
      onAct();
      void queryClient.invalidateQueries({ queryKey: projectsKeys.allPrerequisites() });
      void queryClient.invalidateQueries({ queryKey: settingsKeys.cliLaunch });
    },
  };
}
