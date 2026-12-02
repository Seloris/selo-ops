import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, problemMessage } from "../../../api/client.ts";
import type { components } from "../../../api/schema.d.ts";
import { isSameKey, keyBytes } from "../../../shared/lib/notifications.ts";
import { settingsKeys } from "../../settings/data/settingsKeys.ts";
import { desktopInvoke, isWebPushUsed } from "./desktop.ts";

// null while still checking; "desktop": the desktop app's window, notified through Windows (`desktop` FR-06).
export type PushDeviceState = "desktop" | "unsupported" | "denied" | "unregistered" | "registered" | null;

export interface PushDevice {
  state: PushDeviceState;
  isActivating: boolean;
  error: string | null;
  activate(): void;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const deviceKey = [...settingsKeys.pushKey, "device"] as const;
const READY_MS = 10_000;

// app FR-05, FR-16: whether this device receives the pushes, and its registration from a tap, never on its own.
export function usePushDevice(): PushDevice {
  const queryClient = useQueryClient();
  const isSupported = isWebPushUsed();
  const { data: key } = useQuery({
    queryKey: settingsKeys.pushKey,
    queryFn: async () => {
      const { data, error } = await api.GET("/v1/push/key");
      if (error !== undefined) throw new Error(problemMessage(error));
      return data.publicKey;
    },
    // Read again on focus too: keys generated again (a database reset) unregister this device.
    enabled: isSupported,
  });
  // Read again when the window regains the focus: a permission changed in the browser's settings shows then.
  const { data: state = null } = useQuery({
    queryKey: [...deviceKey, key],
    queryFn: async (): Promise<PushDeviceState> => {
      if (Notification.permission === "denied") return "denied";
      // A service worker that never comes (its registration failed) leaves this device without push.
      const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), READY_MS))]);
      if (registration === null) return "unsupported";
      const subscription = await registration.pushManager.getSubscription();
      return Notification.permission === "granted" && subscription !== null && isSameKey(subscription.options.applicationServerKey, key!) ? "registered" : "unregistered";
    },
    enabled: key !== undefined,
  });
  const [isActivating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activate = async (publicKey: string) => {
    setActivating(true);
    setError(null);
    try {
      // First, in the tap itself: a browser asks its permission only from a gesture.
      const permission = await Notification.requestPermission();
      if (permission === "granted") {
        const { pushManager } = await navigator.serviceWorker.ready;
        let subscription = await pushManager.getSubscription();
        if (subscription !== null && !isSameKey(subscription.options.applicationServerKey, publicKey)) {
          await subscription.unsubscribe();
          subscription = null;
        }
        subscription ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
        const { error: failure } = await api.POST("/v1/push/devices", { body: subscription.toJSON() as components["schemas"]["PushDevice"] });
        if (failure !== undefined) {
          // Unknown to Selo Ops, it would show as registered and never receive anything.
          await subscription.unsubscribe();
          throw new Error(problemMessage(failure));
        }
      }
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setActivating(false);
      await queryClient.invalidateQueries({ queryKey: deviceKey });
    }
  };

  return { state: isSupported ? state : desktopInvoke() !== null ? "desktop" : "unsupported", isActivating, error, activate: () => void (key !== undefined && activate(key)) };
}
