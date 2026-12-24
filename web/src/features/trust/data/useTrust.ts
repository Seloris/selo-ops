import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";

// Sent with a launch whose refusal opens app FR-47's step on this page: the header's notice (FR-48) is not raised for it.
export const TRUST_STEP_HEADERS = { "X-Trust-Step": "1" };

const trustKeys = {
  waiting: ["refused-folders"] as const,
  step: (id: string) => ["refused-folders", id] as const,
};

export class TrustFailure extends Error {
  readonly code: string | null;
  constructor(error: { code?: string }) {
    super(problemMessage(error));
    this.code = error.code ?? null;
    this.name = "TrustFailure";
  }
}

// app FR-48: the folders a refused launch waits on, read every 5 s as the shell's other banner.
export function useRefusedFoldersQuery() {
  return useQuery({
    queryKey: trustKeys.waiting,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/refused-folders");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.folders;
    },
    refetchInterval: 5000,
  });
}

// app FR-47: what the folder declares, read at each opening, never shown from an earlier one nor changed under the click.
export function useTrustStepQuery(id: string) {
  return useQuery({
    queryKey: trustKeys.step(id),
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/refused-folders/{id}", { params: { path: { id } } });
      if (error !== undefined) throw new TrustFailure(error);
      return data;
    },
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
}

// `project` BR-66: the person's click on « Faire confiance », its only caller.
export function useTrustMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.POST("/v1/refused-folders/{id}/trust", { params: { path: { id } } });
      if (error !== undefined) throw new TrustFailure(error);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: trustKeys.waiting, exact: true }),
  });
}

// « Ouvrir Claude Code ici »; `isOpened` false: the command to copy instead.
export function useOpenTerminalMutation() {
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await api.POST("/v1/refused-folders/{id}/terminal", { params: { path: { id } } });
      if (error !== undefined) throw new TrustFailure(error);
      return data;
    },
  });
}

export function useHideRefusedFolderMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await api.POST("/v1/refused-folders/{id}/hide", { params: { path: { id } } });
      if (error !== undefined) throw new TrustFailure(error);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: trustKeys.waiting, exact: true }),
  });
}
