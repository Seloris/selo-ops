import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { sessionsKeys } from "../../sessions/data/sessionsKeys.ts";
import { useQuotaConfirm } from "../../sessions/ui/QuotaConfirm.tsx";
import { rememberingQuota } from "../../sessions/ui/usageQuotas.ts";
import { TRUST_STEP_HEADERS } from "../../trust/data/useTrust.ts";
import { useTrustStep } from "../../trust/pages/TrustStep.tsx";
import { sendAskingTrust } from "../../trust/ui/trustStep.ts";
import { resumedAdd } from "../ui/addProject.ts";
import type { Git } from "../ui/prerequisites.ts";
import { projectsKeys } from "./projectsKeys.ts";

export type FolderList = components["schemas"]["FolderList"];
export type AddProject = Omit<components["schemas"]["AddProject"], "isQuotaOverride">;

// projects FR-29: a refusal or a failure, by the problem's code, worded by the window.
export class AddProjectFailure extends Error {
  readonly code: string | null;
  // What git lacks in the folder the add had initialised, null for any other refusal (projects FR-42).
  readonly git: Git | null;
  constructor(code: string | null, message: string, git: Git | null = null) {
    super(message);
    this.code = code;
    this.git = git;
    this.name = "AddProjectFailure";
  }
}

// projects FR-28: what a folder is, read once its path is typed; never polled.
export function useFolderCheckQuery(path: string | null) {
  return useQuery({
    queryKey: projectsKeys.folder(path ?? ""),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/projects/folder", { params: { query: { path: path ?? "" } } });
      if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error));
      return data;
    },
    enabled: path !== null,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

// `project` BR-75: the folders of one folder; no path, those of the folder proposed; an empty one, the drives.
async function readFolders(path: string | undefined): Promise<FolderList> {
  const { data, error } = await api.GET("/v1/folders", { params: { query: { path } } });
  if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error));
  return data;
}

// `project` BR-74: the parent folder proposed, read each time the window opens.
export function useNewProjectParentQuery(isAdding: boolean) {
  return useQuery({
    queryKey: projectsKeys.newProjectParent(),
    queryFn: async () => (await readFolders(undefined)).path,
    enabled: isAdding,
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

// projects FR-44: the list of folders of « Parcourir… »; a folder that cannot be read leaves the one shown.
export function useFolderBrowser() {
  const [isOpen, setOpen] = useState(false);
  const [list, setList] = useState<FolderList | null>(null);
  const { mutate, reset, isPending, error } = useMutation({
    mutationFn: ({ path, isStart }: { path: string; isStart: boolean }) =>
      // The field's folder may be empty, gone or refused: the list then starts at the one proposed.
      isStart ? (path === "" ? readFolders(undefined) : readFolders(path).catch(() => readFolders(undefined))) : readFolders(path),
  });
  return {
    isOpen,
    list,
    isReading: isPending,
    error,
    start(path: string) {
      setList(null);
      setOpen(true);
      mutate({ path, isStart: true }, { onSuccess: setList });
    },
    go(path: string) {
      if (!isPending) mutate({ path, isStart: false }, { onSuccess: setList });
    },
    // `reset` drops a read under way: its answer never lands in the next list.
    close() {
      reset();
      setOpen(false);
    },
  };
}

// `project` BR-30, BR-31: a project added, then its setup session started or the project rescanned; a setup the quota
// holds asks the person first (`session` BR-68), one in a folder Claude Code does not trust opens `app` FR-47's step, then
// goes on.
export function useAddProjectMutation() {
  const queryClient = useQueryClient();
  const askQuota = useQuotaConfirm();
  const { ask: askTrust } = useTrustStep();
  return useMutation({
    mutationFn: async (body: AddProject) => {
      const sendOnce = rememberingQuota(askQuota);
      const { data, error } = await sendAskingTrust((isAgain) => {
        const add = isAgain ? resumedAdd(body) : body;
        return sendOnce((isQuotaOverride) => api.POST("/v1/projects", { body: isQuotaOverride ? { ...add, isQuotaOverride } : add, headers: TRUST_STEP_HEADERS }));
      }, askTrust);
      if (error !== undefined) throw new AddProjectFailure(error.code ?? null, problemMessage(error), error.git);
      return data;
    },
    // `project` BR-76: awaited, so that the guide opens on an add already read.
    onSuccess: (data) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: projectsKeys.setups() }),
        queryClient.invalidateQueries({ queryKey: projectsKeys.list() }),
        data.outcome === "setup" ? queryClient.invalidateQueries({ queryKey: sessionsKeys.list() }) : undefined,
      ]),
    onError: (error) => {
      // What the window read moved since: its lines say what is missing now (projects FR-42).
      if (error instanceof AddProjectFailure && error.code === "prerequisites_missing") void queryClient.invalidateQueries({ queryKey: projectsKeys.allPrerequisites() });
      // Awaited too: an add refused for trust is followed.
      return queryClient.invalidateQueries({ queryKey: projectsKeys.setups() });
    },
  });
}
