import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { REFRESH_MS } from "../../sessions/data/useSessionsQuery.ts";
import type { Notification } from "./notificationView.ts";

const notificationsKey = ["notifications"] as const;

// app FR-35: the centre's notifications kept by Selo Ops, read every 5 s and when the window regains the focus; a read
// mark shows at once, then the list is read again.
export function useNotifications() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: notificationsKey,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/notifications");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.notifications;
    },
    refetchInterval: REFRESH_MS,
  });
  const markRead = useMutation({
    // null: all of them.
    mutationFn: async (id: number | null) => {
      const { error } = id === null ? await api.POST("/v1/notifications/read") : await api.POST("/v1/notifications/{id}/read", { params: { path: { id } } });
      if (error !== undefined) throw new Error(problemMessage(error));
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: notificationsKey });
      queryClient.setQueryData<Notification[]>(notificationsKey, (list) => list?.map((n) => (id === null || n.id === id ? { ...n, isRead: true } : n)));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: notificationsKey }),
  });
  return { query, markRead: (id: number | null) => markRead.mutate(id) };
}
