import { eq } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import { appSettings } from "./settings.table.js";

const CLI_LAUNCH = "cliLaunch";
const WORKER_CHECK = "workerCheck";

// `settings` BR-05: Selo Ops' own settings, in its database.
export interface AppSettingsRepository {
  // Off while never set.
  isCliLaunch(): Promise<boolean>;
  setCliLaunch(isOn: boolean): Promise<void>;
  // « Worker de vérification » (`worker` BR-02): off while never set.
  isWorkerCheck(): Promise<boolean>;
  setWorkerCheck(isOn: boolean): Promise<void>;
  // Another value of Selo Ops' own (web push's keys and notify choice), undefined while never set.
  read(key: string): Promise<unknown>;
  write(key: string, value: unknown): Promise<void>;
  // Written only while never set: two first uses at once keep the same value.
  writeOnce(key: string, value: unknown): Promise<void>;
}

export function createAppSettingsRepository(db: Database): AppSettingsRepository {
  const read = async (key: string) => {
    const [row] = await db.select({ value: appSettings.value }).from(appSettings).where(eq(appSettings.key, key));
    return row?.value;
  };
  const write = async (key: string, value: unknown) => {
    await db.insert(appSettings).values({ key, value }).onConflictDoUpdate({ target: appSettings.key, set: { value } });
  };
  return {
    isCliLaunch: async () => (await read(CLI_LAUNCH)) === true,
    setCliLaunch: (isOn) => write(CLI_LAUNCH, isOn),
    isWorkerCheck: async () => (await read(WORKER_CHECK)) === true,
    setWorkerCheck: (isOn) => write(WORKER_CHECK, isOn),
    read,
    write,
    writeOnce: async (key, value) => {
      await db.insert(appSettings).values({ key, value }).onConflictDoNothing({ target: appSettings.key });
    },
  };
}
