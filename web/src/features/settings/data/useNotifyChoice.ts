import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import { clearCarryOver, EMPTY_CHOICE, readCarryOver, type NotifyChoice } from "../../../shared/lib/flags.ts";
import { settingsKeys } from "./settingsKeys.ts";

// The 5 s of the app's other reads (sessions-live FR-02).
const REFRESH_MS = 5000;

// Once per page load, whichever of the shell and the sessions page reads the choice first.
let isCarryOverDone = false;

// app FR-05, FR-07, sessions-live FR-42: the notify choice kept by Selo Ops, read again when the window regains the
// focus, so that a change made on another device shows here.
export function useNotifyChoice() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: settingsKeys.notify,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/notify");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    // Read every 5 s too: each save carries the whole choice, so a stale one would bring back another device's change.
    refetchInterval: REFRESH_MS,
  });
  // In order, one at a time: each change carries the whole choice.
  const save = useMutation({
    mutationKey: settingsKeys.notify,
    scope: { id: "notify" },
    mutationFn: async (choice: NotifyChoice) => {
      const { data, error } = await api.PUT("/v1/notify", { body: choice });
      if (error !== undefined) throw new Error(problemMessage(error));
      return data;
    },
    // Read again once the last change is saved (or refused): a read made meanwhile may have brought back an older choice.
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: settingsKeys.notify }) === 1) return queryClient.invalidateQueries({ queryKey: settingsKeys.notify });
    },
  });
  const { mutateAsync } = save;

  // What this browser remembered before is sent once when Selo Ops holds nothing yet, then removed.
  useEffect(() => {
    if (query.data === undefined || isCarryOverDone) return;
    isCarryOverDone = true;
    const stored = readCarryOver();
    if (stored === null) return;
    if (query.data.states.length > 0 || query.data.flagged.length > 0) return clearCarryOver();
    // The projects' choices Selo Ops keeps stay in the cache: a change made before the next read would drop them.
    queryClient.setQueryData(settingsKeys.notify, { ...query.data, ...stored });
    // A failure keeps the stored values: the next page load tries again.
    mutateAsync(stored).then(clearCarryOver, () => undefined);
  }, [query.data, queryClient, mutateAsync]);

  // Applied at once, from the latest choice, so that quick changes build on each other. Nothing before the choice is
  // read: a whole choice built on an empty one would wipe what Selo Ops keeps.
  const update = (change: (choice: NotifyChoice) => NotifyChoice) => {
    const current = queryClient.getQueryData<NotifyChoice>(settingsKeys.notify);
    if (current === undefined) return;
    void queryClient.cancelQueries({ queryKey: settingsKeys.notify });
    const next = change(current);
    queryClient.setQueryData(settingsKeys.notify, next);
    save.mutate(next);
  };

  return { choice: query.data ?? EMPTY_CHOICE, update };
}
