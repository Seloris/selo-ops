import { z } from "zod";
import type { AppSettingsRepository } from "../settings/settings.repository.js";

// `server` BR-11: the apps' settings are Selo Ops' own, one row of its database.
const KEY = "apps";

const appSettingSchema = z.object({ isShown: z.boolean().optional(), name: z.string().optional(), description: z.string().optional() });
// By project id, then component name.
const storedSchema = z.record(z.string(), z.record(z.string(), appSettingSchema.catch(() => ({}))).catch(() => ({})));

export type AppSetting = z.infer<typeof appSettingSchema>;
export type StoredAppSettings = z.infer<typeof storedSchema>;

export interface AppSettingsStore {
  read(): Promise<StoredAppSettings>;
  // One change at a time: a read's clean-up and the person's writes never lose each other's.
  update(change: (settings: StoredAppSettings) => void): Promise<StoredAppSettings>;
}

export function createAppSettingsStore(appSettings: AppSettingsRepository): AppSettingsStore {
  const read = async () => storedSchema.catch(() => ({})).parse((await appSettings.read(KEY)) ?? {});
  let queue: Promise<unknown> = Promise.resolve();
  return {
    read,
    update: (change) => {
      const next = queue.then(async () => {
        const settings = await read();
        change(settings);
        await appSettings.write(KEY, settings);
        return settings;
      });
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
