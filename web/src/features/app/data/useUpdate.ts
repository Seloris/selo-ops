import { useMutation, useQuery } from "@tanstack/react-query";
import { api, problemMessage } from "../../../api/client.ts";
import { desktopInvoke } from "./desktop.ts";
import { waitForApi, type UpdateAction } from "./update.ts";

const invoke = desktopInvoke();

// `desktop` FR-10: the desktop app's own version, read once in its window (Tauri's `app` plugin); null in a browser or
// when the app refuses the read: no installer is then offered.
export function useDesktopVersionQuery() {
  return useQuery({
    queryKey: ["desktop", "version"],
    queryFn: async () => {
      try {
        const version = await invoke?.("plugin:app|version", {});
        return typeof version === "string" ? version : null;
      } catch {
        return null;
      }
    },
    enabled: invoke !== null,
    staleTime: Infinity,
  });
}

// app FR-28: the app's changelog, read each time the panel opens (`opening`, null while closed).
export function useAppChangelogQuery(opening: number | null) {
  return useQuery({
    queryKey: ["builds", "changelog", opening ?? 0],
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/builds/changelog");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.text;
    },
    enabled: opening !== null,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const readHealth = () => api.GET("/health").then(({ data }) => data ?? ("failed" as const), () => "failed" as const);

// app FR-29, `desktop` FR-10: « Mettre à jour ». `install` launches the installer (the app then quits; a refusal is the
// mutation's error, its reason shown); `restart` has the desktop app restart the API, then reloads, a refusal (not
// started by the desktop app in « Build ») reloading only; `reload` reloads.
export function useRunUpdateMutation() {
  return useMutation({
    mutationFn: async ({ action, runningApi }: { action: UpdateAction; runningApi: string | null }) => {
      if (action === "install") {
        if (invoke === null) throw new Error("");
        await invoke("install_update", {}).catch((reason: unknown) => {
          throw new Error(typeof reason === "string" ? reason : reason instanceof Error ? reason.message : "");
        });
      } else {
        if (action === "restart") {
          const { response } = await api.POST("/v1/builds/restart").catch(() => ({ response: null }));
          if (response?.status === 202) await waitForApi(runningApi, readHealth, pause, Date.now);
        }
        window.location.reload();
      }
      // The app quits or the page goes: the button stays « Mise à jour… » meanwhile.
      await new Promise(() => undefined);
    },
  });
}
