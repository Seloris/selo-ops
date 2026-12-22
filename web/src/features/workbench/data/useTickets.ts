import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { WorkbenchFailure, workbenchKeys } from "./useWorkbench.ts";

// `workbench` FR-42 to FR-53, `ticket` BR-01 to BR-10: the board's tickets.

type TicketInput = components["schemas"]["TicketInput"];
type TicketPatch = components["schemas"]["TicketPatch"];
const failureOf = (error: { code?: string }) => new WorkbenchFailure(error.code ?? null, problemMessage(error));
export const ticketsKey = (projectId: string) => [...workbenchKeys.all, "tickets", projectId] as const;
const ticketPath = (projectId: string, ticketId: number) => ({ params: { path: { id: projectId, ticketId: String(ticketId) } } });

const fetchTickets = async (projectId: string, status?: "archived") => {
  const { data, error } = await api.GET("/v1/projects/{id}/tickets", { params: { path: { id: projectId }, query: status === undefined ? {} : { status } } });
  if (error !== undefined) throw failureOf(error);
  return data;
};

// FR-42: read again every 5 s; a failed refresh keeps the last ones read. Null: not read (`sessions-live` FR-145: no
// session's detail open, or its project not known).
export function useTicketsQuery(projectId: string | null) {
  return useQuery({
    queryKey: ticketsKey(projectId ?? ""),
    enabled: projectId !== null,
    queryFn: () => fetchTickets(projectId ?? ""),
    refetchInterval: 5_000,
  });
}

// FR-42, `ticket` BR-26: the archived tickets, read only while `enabled` (« Archivé » unfolded, or one of them opened);
// under the board's key, so that its mutations read them again.
export function useArchivedTicketsQuery(projectId: string, enabled: boolean) {
  return useQuery({ queryKey: [...ticketsKey(projectId), "archived"], enabled, queryFn: () => fetchTickets(projectId, "archived"), refetchInterval: 5_000 });
}

// `ticket` BR-26: the archived tickets of each project, for a session's or a work's ticket put away (`sessions-live` FR-145,
// FR-156, `deliveries` FR-04); the same cache as the board's.
export function useArchivedTicketsQueries(projectIds: readonly string[]) {
  return useQueries({ queries: projectIds.map((id) => ({ queryKey: [...ticketsKey(id), "archived"], queryFn: () => fetchTickets(id, "archived"), refetchInterval: 5_000 })) });
}

// `sessions-live` FR-156: the tickets of the projects whose landings are listed, the same cache, for their works' tickets.
export function useTicketsQueries(projectIds: readonly string[]) {
  return useQueries({ queries: projectIds.map((id) => ({ queryKey: ticketsKey(id), queryFn: () => fetchTickets(id), refetchInterval: 5_000 })) });
}

function useTicketMutation<V, R>(projectId: string, call: (variables: V) => Promise<{ data?: R; error?: { code?: string } }>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (variables: V) => {
      const { data, error } = await call(variables);
      if (error !== undefined) throw failureOf(error);
      return data as R;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ticketsKey(projectId) }),
  });
}

export const useCreateTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, (body: TicketInput) => api.POST("/v1/projects/{id}/tickets", { params: { path: { id: projectId } }, body }));

// FR-61, `ticket` BR-20: « Générer les tickets », in one write; the answer holds only those created.
export const useCreateTicketsMutation = (projectId: string) =>
  useTicketMutation(projectId, (body: components["schemas"]["TicketBatchInput"]) => api.POST("/v1/projects/{id}/tickets/batch", { params: { path: { id: projectId } }, body }));

export const useUpdateTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, ({ ticketId, patch }: { ticketId: number; patch: TicketPatch }) => api.PATCH("/v1/projects/{id}/tickets/{ticketId}", { ...ticketPath(projectId, ticketId), body: patch }));

// FR-44, FR-48, `ticket` BR-29: a move acting on its session, the action the question chose (none: an immediate move).
export const useMoveTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, ({ ticketId, move }: { ticketId: number; move: components["schemas"]["TicketMove"] }) => api.POST("/v1/projects/{id}/tickets/{ticketId}/move", { ...ticketPath(projectId, ticketId), body: move }));

// FR-74, `ticket` BR-30: « Rattacher » (`isAccepted`) or « Non » on a session waiting for the ticket.
export const useAttachTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, ({ ticketId, attach }: { ticketId: number; attach: components["schemas"]["TicketAttach"] }) => api.POST("/v1/projects/{id}/tickets/{ticketId}/attach", { ...ticketPath(projectId, ticketId), body: attach }));

// FR-54, `ticket` BR-13: deleted, whatever its type or status.
export const useDeleteTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, (ticketId: number) => api.DELETE("/v1/projects/{id}/tickets/{ticketId}", ticketPath(projectId, ticketId)));

// FR-73: « Archiver les mergés », every « Mergé » ticket in one write.
export const useArchiveDeliveredMutation = (projectId: string) =>
  useTicketMutation(projectId, () => api.POST("/v1/projects/{id}/tickets/archive-delivered", { params: { path: { id: projectId } } }));

// `dev-agent` BR-12: with the launch choices of the button's menu, none for the defaults.
export const useLaunchTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, ({ ticketId, launch, mode, isTested }: { ticketId: number; launch?: components["schemas"]["DevLaunch"] | undefined; mode?: "orchestrator" | undefined; isTested?: boolean | undefined }) =>
    api.POST("/v1/projects/{id}/tickets/{ticketId}/launch", {
      ...ticketPath(projectId, ticketId),
      ...(launch === undefined && mode === undefined && isTested === undefined ? {} : { body: { ...(launch === undefined ? {} : { launch }), ...(mode === undefined ? {} : { mode }), ...(isTested === undefined ? {} : { isTested }) } }),
    }),
  );

// FR-84, `ticket` BR-31: « Passer par la file de test », its session's too.
export const useTicketTestChoiceMutation = (projectId: string) =>
  useTicketMutation(projectId, ({ ticketId, isTested }: { ticketId: number; isTested: boolean }) => api.PUT("/v1/projects/{id}/tickets/{ticketId}/test-choice", { ...ticketPath(projectId, ticketId), body: { isTested } }));

// FR-49: a research of its own on an idea, recorded on it.
export const useResearchTicketMutation = (projectId: string) =>
  useTicketMutation(projectId, (ticketId: number) => api.POST("/v1/projects/{id}/tickets/{ticketId}/research", ticketPath(projectId, ticketId)));

// FR-47, `ticket` BR-03: Auto's suggestion, from the text and the files attached (the run reads their images); never cached.
export const useSuggestTicketMutation = (projectId: string) =>
  useMutation({
    mutationFn: async ({ text, attachments }: { text: string; attachments?: string[] }) => {
      const { data, error } = await api.POST("/v1/projects/{id}/tickets/suggest", { params: { path: { id: projectId } }, body: { text, ...(attachments === undefined || attachments.length === 0 ? {} : { attachments }) } });
      if (error !== undefined) throw failureOf(error);
      return data;
    },
  });
