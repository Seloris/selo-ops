import { z } from "zod";
import type { AppSettingsRepository } from "../settings/settings.repository.js";

// `server` BR-11: the server settings are Selo Ops' own, one row of its database.
const KEY = "servers";

export const seenServiceSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    port: z.number().int().min(1).max(65535).optional(),
    windowsService: z.string().trim().regex(/^[\w .-]{1,100}$/).optional(),
    processName: z.string().trim().regex(/^[\w .-]{1,100}$/).optional(),
  })
  .refine((s) => [s.port, s.windowsService, s.processName].filter((v) => v !== undefined).length === 1, { message: "A port, a Windows service name or a process name, exactly one" })
  .meta({ id: "SeenService" });
export type SeenService = z.infer<typeof seenServiceSchema>;

const projectSettingsSchema = z.object({
  // `server` BR-08.
  isFixedPortsForced: z.boolean().optional(),
  // `server` BR-09.
  seen: z.array(seenServiceSchema).optional(),
  // `server` BR-07: the person's word on whether a component reloads by itself, per component name.
  reloads: z.record(z.string(), z.boolean()).optional(),
});
const serverSettingsSchema = z.object({
  isKeepAlive: z.boolean().optional(),
  isRestartOnChange: z.boolean().optional(),
  // `server` BR-06: started by Selo Ops and not stopped since, for the restart after a reboot.
  isWantedRunning: z.boolean().optional(),
  // The keeper's restart attempts after a crash, by their time, within the last 10 minutes.
  crashes: z.array(z.string()).optional(),
  givenUpAt: z.string().optional(),
  givenUpLine: z.string().nullable().optional(),
});
const storedSchema = z.object({
  projects: z.record(z.string(), projectSettingsSchema.catch(() => ({}))).catch(() => ({})),
  // By `serverKey`.
  servers: z.record(z.string(), serverSettingsSchema.catch(() => ({}))).catch(() => ({})),
});

export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ServerSettings = z.infer<typeof serverSettingsSchema>;
export type StoredSettings = z.infer<typeof storedSchema>;

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
// A service's key has no checkout: one per project (`server` BR-01).
export const serverKey = (projectId: string, checkout: string | null, name: string) => `${projectId}\n${checkout === null ? "" : norm(checkout)}\n${name}`;
export const keyParts = (key: string) => {
  const [projectId = "", checkout = "", name = ""] = key.split("\n");
  return { projectId, checkout: checkout === "" ? null : checkout, name };
};

export interface ServerSettingsStore {
  read(): Promise<StoredSettings>;
  // One change at a time: the keeper's tick and the person's writes never lose each other's.
  update(change: (settings: StoredSettings) => void): Promise<StoredSettings>;
}

export function createServerSettingsStore(appSettings: AppSettingsRepository): ServerSettingsStore {
  const read = async () => storedSchema.catch(() => ({ projects: {}, servers: {} })).parse((await appSettings.read(KEY)) ?? {});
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
